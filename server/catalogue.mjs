import { createHash } from 'node:crypto';
import { sendDocument } from './documentResponse.mjs';
import { timedQuery } from './requestTiming.mjs';
import { applyWorkspaceChanges } from '../shared/workspaceChanges.mjs';

// Build the dashboard in PostgreSQL. No lesson HTML, scheme snapshots, topic
// text or revision bodies cross the database connection on these reads.
const workspaceSql = `
  SELECT revision, jsonb_build_object(
    'selected', value->'selected', 'updatedAt', value->'updatedAt',
    'projects', CASE WHEN value ? 'projects' THEN COALESCE((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id',p->'id','name',p->'name','className',p->'className','subject',p->'subject',
        'term',p->'term','sessionId',p->'sessionId','classId',p->'classId',
        'subjectId',p->'subjectId','sourceSchemeId',p->'sourceSchemeId',
        'weekCount',jsonb_array_length(p->'weeks'))))
      FROM jsonb_array_elements(value->'projects') p), '[]') END
  ) AS value FROM studio_documents WHERE key='workspace'`;
const curriculumSql = `
  SELECT revision, jsonb_strip_nulls(jsonb_build_object(
    'version',value->'version',
    'sessions',CASE WHEN value ? 'sessions' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',r->'id','label',r->'label','startsIn',r->'startsIn','active',r->'active'))
      FROM jsonb_array_elements(value->'sessions') r),'[]') END,
    'classes',CASE WHEN value ? 'classes' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',r->'id','name',r->'name','stage',r->'stage','rank',r->'rank','active',r->'active'))
      FROM jsonb_array_elements(value->'classes') r),'[]') END,
    'subjects',CASE WHEN value ? 'subjects' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',r->'id','classId',r->'classId','name',r->'name','order',r->'order','active',r->'active'))
      FROM jsonb_array_elements(value->'subjects') r),'[]') END,
    'schemes', CASE WHEN value ? 'schemes' THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',s->'id','sessionId',s->'sessionId','classId',s->'classId','subjectId',s->'subjectId',
        'term',s->'term','status',s->'status','weekCount',jsonb_array_length(s->'weeks'),
        'topicCount',(SELECT COALESCE(sum(jsonb_array_length(w->'topics')),0)
                      FROM jsonb_array_elements(s->'weeks') w)))
      FROM jsonb_array_elements(value->'schemes') s), '[]') END
  )) AS value FROM studio_documents WHERE key='curriculum'`;

const digest = (item) => createHash('sha256').update(JSON.stringify(item)).digest('base64url');
export function weekHeader(week) {
  if (!week || typeof week.content !== 'string') return null;
  let text = week.content
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  for (const phrase of [
    'Develop the explanation using the approved scheme. Add examples appropriate to the class.',
    'Complete this section before teaching.',
    'Add questions based on the objectives.',
    week.title,
  ]) {
    if (phrase) text = text.split(phrase).join('');
  }
  return { id: week.id, title: week.title, started: text.trim().length >= 40, deferredWeek: digest(week) };
}
export function projectIndex(project) {
  return { ...project, weeks: project.weeks.map(weekHeader) };
}
export function exportProject(project) {
  const { schemeSnapshot, ...lesson } = project;
  return { ...lesson, weeks: project.weeks.map(({ id, title, content, plan }) => ({ id, title, content, plan })) };
}
export function lessonDetail(week) {
  if (!Array.isArray(week.revisions)) return week;
  return { ...week, revisions: week.revisions.map((r) => ({ at: r.at, deferredRevision: digest(r) })) };
}
function incompleteWeek(w) {
  return (
    !w ||
    w.deferredWeek !== undefined ||
    typeof w.content !== 'string' ||
    (w.revisions !== undefined &&
      (!Array.isArray(w.revisions) ||
        w.revisions.some((r) => !r || r.deferredRevision !== undefined || typeof r.content !== 'string')))
  );
}
export function incompleteProject(p) {
  return !p || p.weekCount !== undefined || !Array.isArray(p.weeks) || p.weeks.some(incompleteWeek);
}

// Resolve references only inside the locked project, never across records.
// Matching the complete record digest retains the original conflict semantics.
// A missing or changed reference must fail closed, including for draft replay.
export function applyReferencedChanges(workspace, changes) {
  const stale = {
    ok: false,
    status: 409,
    error: 'The saved lesson changed. Compare your draft with the latest version.',
  };
  const invalid = { ok: false, status: 400, error: 'Incomplete workspace change' };
  const expanded = [];
  for (const change of changes) {
    if (!change || !Object.hasOwn(change, 'before') || !Object.hasOwn(change, 'after')) return invalid;
    const project = workspace?.projects?.find((p) => p.id === change.projectId);
    function resolveWeek(w) {
      if (!w) return w;
      const saved = project?.weeks?.find((item) => item.id === w.id);
      if (w.deferredWeek !== undefined) {
        return saved && digest(saved) === w.deferredWeek ? saved : null;
      }
      if (!Array.isArray(w.revisions)) return w;
      return {
        ...w,
        revisions: w.revisions.map((r) =>
          r?.deferredRevision === undefined
            ? r
            : saved?.revisions?.find((x) => x.at === r.at && digest(x) === r.deferredRevision),
        ),
      };
    }
    function resolve(item) {
      if (change.kind === 'week') return resolveWeek(item);
      if (change.kind === 'project' && Array.isArray(item?.weeks))
        return { ...item, weeks: item.weeks.map(resolveWeek) };
      return item;
    }
    const after = resolve(change.after);
    const incomplete =
      change.kind === 'week'
        ? incompleteWeek
        : change.kind === 'project'
          ? incompleteProject
          : (p) => !p || p.weekCount !== undefined;
    if (after !== null && incomplete(after)) return stale;
    if (change.after !== null && after === null) return stale;
    let before = resolve(change.before);
    if (change.before !== null && incomplete(before)) {
      // A successful save can evict the oldest checkpoint. A replay is safe
      // only if the existing merge check confirms that 'after' already matches.
      const current = change.kind === 'week' ? project?.weeks?.find((w) => w.id === change.weekId) : project;
      if (!current || !after || !applyWorkspaceChanges(workspace, [{ ...change, before: after, after }]).ok)
        return stale;
      before = after;
    }
    expanded.push({ ...change, before, after });
  }
  return applyWorkspaceChanges(workspace, expanded);
}

export function installCatalogue(app, pool) {
  // Keep at most one small serialized directory for each of the two stores.
  // Recheck its database version on every request, including after other workers write.
  for (const [key, sql] of [
    ['curriculum', curriculumSql],
    ['workspace', workspaceSql],
  ]) {
    let cached;
    app.get('/api/catalogue/' + key, async (req, res) => {
      if (cached) {
        const { rows } = await timedQuery(
          pool,
          req,
          res,
          'version',
          'SELECT revision FROM studio_documents WHERE key=$1',
          [key],
        );
        if (rows[0]?.revision === cached.revision) return sendDocument(req, res, cached.body);
      }
      const { rows } = await timedQuery(pool, req, res, 'directory', sql, []);
      const body = JSON.stringify(rows[0] ?? { revision: 0, value: null });
      if (rows[0]) cached = { revision: rows[0].revision, body };
      await sendDocument(req, res, body);
    });
  }

  const projectSql = `SELECT revision, p AS value FROM studio_documents
    CROSS JOIN LATERAL jsonb_array_elements(value->'projects') p
    WHERE key='workspace' AND p->>'id'=$1 LIMIT 2`;
  const weekSql = `SELECT revision, w AS value FROM studio_documents
    CROSS JOIN LATERAL jsonb_array_elements(value->'projects') p
    CROSS JOIN LATERAL jsonb_array_elements(p->'weeks') w
    WHERE key='workspace' AND p->>'id'=$1 AND w->>'id'=$2 LIMIT 2`;
  const schemeSql = `SELECT revision, s AS value FROM studio_documents
    CROSS JOIN LATERAL jsonb_array_elements(value->'schemes') s
    WHERE key='curriculum' AND s->>'id'=$1 LIMIT 2`;
  function read(path, sql, project) {
    app.get(path, async (req, res) => {
      const { projectId, weekId, schemeId } = req.params;
      const { rows } = await timedQuery(
        pool,
        req,
        res,
        'detail',
        sql,
        weekId ? [projectId, weekId] : [projectId ?? schemeId],
      );
      if (!rows.length) return res.sendStatus(404);
      if (rows.length !== 1) return res.sendStatus(409);
      await sendDocument(req, res, JSON.stringify({ revision: rows[0].revision, value: project(rows[0].value) }));
    });
  }
  read('/api/schemes/:schemeId', schemeSql, (s) => s);
  // Bound response size and scan the workspace once for each small batch.
  app.get('/api/lessons/export-batch', async (req, res) => {
    const ids = Array.isArray(req.query.ids) ? req.query.ids : [req.query.ids];
    if (ids.length < 1 || ids.length > 3 || ids.some(id => typeof id !== 'string' || !id || id.length > 128) || new Set(ids).size !== ids.length)
      return res.sendStatus(400);
    const { rows } = await timedQuery(pool, req, res, 'export-batch',
      `SELECT revision, p AS value FROM studio_documents
      CROSS JOIN LATERAL jsonb_array_elements(value->'projects') p
      WHERE key='workspace' AND p->>'id'=ANY($1::text[])`, [ids]);
    const byId = new Map(rows.map(row => [row.value.id, row]));
    if (rows.length !== byId.size) return res.sendStatus(409);
    if (ids.some(id => !byId.has(id))) return res.sendStatus(404);
    await sendDocument(req, res, JSON.stringify({ revision: rows[0].revision, value: ids.map(id => exportProject(byId.get(id).value)) }));
  });
  read('/api/lessons/:projectId', projectSql, projectIndex);
  read('/api/lessons/:projectId/full', projectSql, (p) => p);
  read('/api/lessons/:projectId/export', projectSql, exportProject);
  read('/api/lessons/:projectId/weeks/:weekId', weekSql, lessonDetail);
  read('/api/lessons/:projectId/weeks/:weekId/history', weekSql, (w) => ({ id: w.id, revisions: w.revisions ?? [] }));
}

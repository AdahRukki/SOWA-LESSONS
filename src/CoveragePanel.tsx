import {checkSchemeCoverage} from './schemeCoverage';
import type {SchemeOfWork} from './academic';
import {useState} from 'react';
import {useDetail,DetailNotice} from './useDetail';
import {prepareWeeks} from './catalogue';
import type {ClassExportProject} from './classExportSelection';
export default function CoveragePanel({scheme,project}:{scheme:SchemeOfWork|null;project:ClassExportProject}){
 const [requested,setRequested]=useState(false);
 const missing=project.weeks.filter(w=>w.deferredWeek);
 const request=useDetail(scheme&&requested&&missing.length?JSON.stringify([project.id,missing.map(w=>w.id)]):null,
  signal=>prepareWeeks(project,project.weeks.map(w=>w.id),undefined,signal));
 if(!scheme)return <section className="coverage-panel"><strong>Curriculum coverage</strong><p>This document is not linked to a saved Scheme of Work.</p></section>;
 if(missing.length&&!request.data)return <section className="coverage-panel">
  <strong>Curriculum coverage</strong>
  {!requested&&<button onClick={()=>setRequested(true)}>Load all weeks and check coverage</button>}
  <DetailNotice label="coverage" request={request}/>
 </section>;
 const weeks=project.weeks.map(w=>w.deferredWeek?request.data!.weeks.find(item=>item.id===w.id)!:w);
 const report=checkSchemeCoverage(scheme,weeks);
 return <section className="coverage-panel"><h3>Curriculum coverage</h3><p>{report.covered} of {report.total} topics and subtopics mentioned ({report.percent}%)</p><progress value={report.covered} max={Math.max(report.total,1)} aria-label="Curriculum coverage"/><p className="coverage-note">This is a text-presence check, not proof that a topic has been adequately explained or taught.</p>{report.missing.length?<details><summary>{report.missing.length} missing items — view</summary><ul>{report.missing.map((item,i)=><li key={i}>Week {item.week}: {item.kind} — {item.name}</li>)}</ul></details>:<p>{report.total?'All listed items appear in the lesson text. Review the explanations manually.':'This scheme has no topics to check.'}</p>}</section>
}

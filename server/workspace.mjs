// Update a single lesson without replacing other projects or curriculum records.
export function replaceLessonContent(value,projectId,weekId,previousContent,content){
 const projects=value?.projects;
 if(!Array.isArray(projects))return {ok:false,status:404,error:'Workspace not available'};
 const matches=projects.filter(p=>p.id===projectId);
 if(matches.length!==1||!Array.isArray(matches[0].weeks))return {ok:false,status:404,error:'Lesson project not found'};
 const project=matches[0],weeks=project.weeks.filter(w=>w.id===weekId);
 if(weeks.length!==1)return {ok:false,status:404,error:'Lesson week not found'};
 const week=weeks[0];
 // A lost acknowledgement can be retried without rewriting the week.
 if(content===week.content)return {ok:true,changed:false,value};
 if(week.content!==previousContent)return {ok:false,status:409,error:'This lesson changed in another session. Copy your changes before reloading.'};
 return {ok:true,changed:true,value:{...value,updatedAt:new Date().toISOString(),projects:projects.map(p=>p===project?{...p,weeks:p.weeks.map(w=>w===week?{...w,content}:w)}:p)}};
}

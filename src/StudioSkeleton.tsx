function Block({width,height=14}:{width:string;height?:number}){
 return <span className="studio-skeleton-block" style={{width,height}}/>;
}
export function StudioSkeleton({accountBar=false,library=false}:{accountBar?:boolean;library?:boolean}){
 return <div className="studio-loading" aria-busy="true">
 <span className="studio-skeleton-sr" role="status">Loading SOWA Lessons workspace</span>
 <div aria-hidden="true">
 {accountBar&&<div className="studio-skeleton-account"><Block width="46px"/><Block width="114px" height={26}/><Block width="120px" height={26}/><Block width="64px" height={26}/></div>}
 {library?<div className="studio-skeleton-library"><Block width="220px" height={32}/><Block width="min(100%, 440px)" height={16}/><div className="studio-skeleton-library-card"><Block width="180px" height={20}/><Block width="min(100%, 340px)" height={38}/></div><div className="studio-skeleton-library-card"><Block width="140px" height={22}/><div className="studio-skeleton-library-fields">{[0,1,2].map(i=><Block key={i} width="100%" height={38}/>)}</div>{[0,1,2,3].map(i=><Block key={i} width={i===3?'65%':'100%'} height={15}/>)}</div></div>:<div className="academic-home academic-studio studio-skeleton">
 <header className="studio-topbar"><div className="studio-logo"><img className="studio-mark-logo" src="/assets/sowa-logo.png" alt=""/><div><strong>SOWA Lessons</strong><small>Curriculum &amp; Publishing Studio</small></div></div><div className="studio-topbar-right"><Block width="110px"/><Block width="88px" height={24}/></div></header>
 <div className="studio-main-nav studio-skeleton-nav">{['142px','126px','145px','118px'].map((width,i)=><div key={i}><Block width={width}/></div>)}</div>
 <div className="academic-intro"><Block width="140px" height={12}/><Block width="min(100%, 305px)" height={37}/><Block width="min(100%, 510px)" height={15}/></div>
 <div className="studio-overview">{[0,1,2].map(i=><div key={i}><Block width="54px" height={30}/><Block width="min(100%, 130px)" height={12}/></div>)}</div>
 <div className="studio-class-search"><Block width="82px" height={12}/><div className="studio-skeleton-search"><Block width="130px"/></div></div>
 {[4,5,3,3].map((count,group)=><section className="class-group" key={group}><h2><Block width={group===0?'90px':group===1?'76px':'160px'} height={18}/></h2><div className="class-card-grid">{Array.from({length:count},(_,i)=><div key={i} className="academic-class-card studio-skeleton-card"><Block width="78px" height={17}/><Block width="100%" height={11}/></div>)}</div></section>)}
 </div>}
 </div></div>;
}

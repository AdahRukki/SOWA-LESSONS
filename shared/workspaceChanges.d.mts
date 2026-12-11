export type WorkspaceChange={kind:'project'|'meta'|'week';projectId:string;weekId?:string;before:unknown;after:unknown};
export function workspaceChanges<T>(before:T[],after:T[]):WorkspaceChange[];
export function applyWorkspaceChanges(value:unknown,changes:WorkspaceChange[]):{ok:boolean;changed?:boolean;value?:unknown;status?:number;error?:string};

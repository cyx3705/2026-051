/** The browser uses the same tools/call envelope and error rules as an MCP client. */
export type ToolBlock={type:string;text?:string;mimeType?:string;data?:string};
export async function invokeTool(name:string,args:object={},signal?:AbortSignal){
 const response=await fetch('/mcp',{method:'POST',signal,headers:{'Content-Type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
 if(!response.ok)throw Error('工具调用失败 · HTTP '+response.status);
 const {error,result}=await response.json();
 if(error||result?.isError)throw Error(error?.message||result?.content?.[0]?.text||'工具执行失败');
 return result;
}
export async function callTool<T>(name:string,args:object={},signal?:AbortSignal):Promise<T>{
 const result=await invokeTool(name,args,signal);
 return result?.content?.[0]?.type==='text'?JSON.parse(result.content[0].text):result;
}

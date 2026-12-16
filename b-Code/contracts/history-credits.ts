// MODE-HISTORY-063. Credits are presentation frames, never dated events.
export type HistoryCredits={heading:string;entries:[string,string][]}[];

export function parseCredits(value:unknown):HistoryCredits|undefined{
 if(value===undefined)return;
 const line=(s:unknown,n:number)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\r\n]/.test(s);
 if(!Array.isArray(value)||!value.length||value.length>10||value.some(group=>
  !line(group?.heading,18)||!Array.isArray(group.entries)||!group.entries.length||group.entries.length>20||
  group.entries.some((pair:unknown)=>!Array.isArray(pair)||pair.length!==2||!line(pair[0],42)||!line(pair[1],90))))
  throw Error('片尾参考资料应分组填写，每项包含资料名称和出处');
 return value;
}

// 1080p design units. At 30 fps the roll advances exactly three pixels per frame.
export const creditsLayout={first:182,heading:84,entry:106,gap:46,speed:90};
const fade=1.5,lead=2,tail=1;
export function creditsFrames(t:{credits?:HistoryCredits;fps:number}){
 if(!t.credits)return 0;
 const {first,heading,entry,gap,speed}=creditsLayout;
 const height=t.credits.reduce((n,g)=>n+heading+entry*g.entries.length+gap,first);
 return Math.ceil((lead+(1080+height)/speed+tail)*t.fps);
}

export function creditsStage(frame:number,fps:number){
 const seconds=frame/fps;
 const progress=Math.min(1,seconds/fade);
 return {black:progress*progress*(3-2*progress),y:1080-(seconds-lead)*creditsLayout.speed};
}
export type CreditsStage=ReturnType<typeof creditsStage>;

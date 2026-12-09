export function user(i: number, region = i % 2 ? 'Beijing' : 'Hong Kong') {
  return { id:`u${i}`,uid:String(i),timestamp:'1506328859000',name:`User ${i}`,gender:'female',email:`email${i}`,phone:`phone${i}`,dept:'dept1',grade:'grade1',language:'en',region,role:'role1',preferTags:'tags1',obtainedCredits:'10' };
}
export function article(i: number, category = i % 2 ? 'science' : 'technology') {
  return { id:`a${i}`,aid:String(i),timestamp:'1506328859000',title:`Article ${i}`,category,abstract:`Abstract ${i}`,articleTags:'tags1',authors:'author1',language:'en',text:`text_a${i}.txt`,image:`image_a${i}_0.jpg,`,video:'' };
}
export function read(i: number, uid: number, aid: number, timestamp = Date.parse('2026-12-07T12:00:00Z')) {
  return { id:`r${i}`,timestamp:String(timestamp),uid:String(uid),aid:String(aid),readTimeLength:'10',agreeOrNot:i%2?'1':'0',commentOrNot:'1',commentDetail:'A comment',shareOrNot:'0' };
}
export const fixture = { users:[user(1),user(2),user(3)],articles:Array.from({length:7},(_,i)=>article(i+1)),reads:[read(1,1,2),read(2,2,2),read(3,1,2),read(4,2,1),read(5,3,3),read(6,2,4),read(7,1,5),read(8,2,6),read(9,1,1,Date.parse('2026-12-06T23:59:59Z'))] };

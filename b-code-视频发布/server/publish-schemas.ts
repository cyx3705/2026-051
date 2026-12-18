import {publishCommands as command} from '../contracts/publishing.js';
export {command};
export const publishSchemas=[
 {
  name:command.accountStatus,
  description:'查B站登录状态。扫码用nomos_bilibili_login。',
  inputSchema:{type:'object',properties:{verify:{type:'boolean'},account:{type:'string'}}}
 },
 {
  name:command.login,
  description:'发起B站扫码登录，立即返回二维码PNG。',
  inputSchema:{type:'object',properties:{refresh:{type:'boolean'}}}
 },
 {
  name:command.logout,
  description:'清除B站账号会话。',
  inputSchema:{type:'object',properties:{account:{type:'string'}}}
 },
 {
  name:command.publish,
  description:'上传至B站草稿或投稿，默认草稿，追加分P须明确 isDraft=false。用 nomos_publish_status 查询。',
  inputSchema:{
   type:'object',
   properties:{
    account:{type:'string'},
    title:{type:'string',description:'投稿标题（留空沿用成片默认标题）'},
    description:{type:'string'},
    descriptionMode:{enum:['minimal','timeline','custom']},
    coverPath:{type:'string'},
    coverMode:{enum:['auto','first-frame']},
    folder:{type:'string'},
    videoPath:{type:'string',description:'用 nomos_publish_videos 返回的 mp4Path'},
    isDraft:{type:'boolean',description:'true草稿|false投稿'},
    declaration:{type:'string'},
    partition:{type:'string'},
    tags:{type:'array',items:{type:'string'}},
    appendToBvid:{type:'string',description:'追加到BV分P'},
    appendLatest:{type:'boolean',description:'追加到最近稿件'},
    partTitle:{type:'string',description:'分P标题'},
    waitSeconds:{type:'number'}
   }
  }
 },
 {name:command.videos,description:'列出宿主和已挂载模式的 MP4，可按标题过滤。',inputSchema:{type:'object',properties:{filter:{type:'string'},verbose:{type:'boolean',description:'包含文件大小、封面和投稿记录'}}}},
 {name:command.status,description:'查看投稿任务与回执。',inputSchema:{type:'object',properties:{taskId:{type:'string'},waitSeconds:{type:'number',minimum:0,maximum:60}}}},
 {name:command.cancel,description:'取消投稿任务。',inputSchema:{type:'object',properties:{taskId:{type:'string'}},required:['taskId']}}
];

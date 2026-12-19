import type {VideoKind} from '../../b-code-共享组件/media/contracts/video-form.js';

export const publishCommands={
 accountStatus:'nomos_bilibili_status',
 login:'nomos_bilibili_login',
 logout:'nomos_bilibili_logout',
 publish:'nomos_publish_bilibili',
 videos:'nomos_publish_videos',
 status:'nomos_publish_status',
 cancel:'nomos_publish_cancel',
} as const;
export type TaskState='queued'|'running'|'completed'|'failed'|'cancelled';
export type TaskKind='bilibili';
export interface TaskInfo { id:string; kind:TaskKind; state:TaskState; progress:number; message:string; output?:string; result?:unknown; created:string }
export interface BilibiliAccountInfo {
 key:string;
 loggedIn:boolean;
 mid?:number;
 uname?:string;
 checkedAt:string;
 active?:boolean;
}
export interface BilibiliStatusResponse {
 loggedIn:boolean;
 activeAccount?:BilibiliAccountInfo;
 accounts:BilibiliAccountInfo[];
 checkedAt:string;
 loginInProgress?:boolean;
 qrAvailable?:boolean;
 lastError?:string;
}
export interface BilibiliPublishConfig {
 account?:string;
 title?:string;
 folder?:string;
 videoPath?:string;
 description?:string;
 descriptionMode?:'minimal'|'timeline'|'custom';
 coverPath?:string;
 coverMode?:'auto'|'first-frame';
 isDraft?:boolean;
 headless?:boolean;
 declaration?:string;
 partition?:string;
 tags?:string[];
 appendToBvid?:string;
 appendLatest?:boolean;
 partTitle?:string;
}
export interface BilibiliPublishResult {
 mode:'draft'|'submitted';
 account?:{mid?:number;uname?:string;key:string};
 folder?:string;
 videoPath:string;
 coverPath:string;
 title:string;
 declaration:string;
 partition:string;
 tags:string[];
 description:string;
 url:string;
 bvid?:string;
 draftId?:string;
 verifyStatus?:string;
 receiptPath?:string;
 submittedAt:string;
}
export interface ExportFolderSummary {
 folder:string;
 hasMp4:boolean;
 source:string;
 mp4Path:string;
 mp4SizeBytes?:number;
 hasCover?:boolean;
 coverPath?:string;
 updatedAt:string;
 title:string;
 fixedDeclaration:string;
 fixedPartition:string;
 fixedTags:string[];
 defaultDescription:string;
 compliant:boolean;
 issues:string[];
 kind?:VideoKind;
 published?:BilibiliPublishResult|null;
}

export const historyTools={
 list:'nomos_list_history_projects',open:'nomos_open_history_project',
 westward:'nomos_get_westward_project',validate:'nomos_validate_historical_project',
 land:'nomos_history_land',sidebar:'nomos_history_sidebar',
 photo:'nomos_history_photo',events:'nomos_history_events',preview:'nomos_history_preview',
 export:'nomos_export_history',status:'nomos_history_export_status',cancel:'nomos_cancel_history_export'
} as const;
export const photoTools={
 countries:'nomos_photo_countries',cities:'nomos_photo_cities',selection:'nomos_save_photo_selection',
 render:'nomos_country_photo',area:'nomos_photo_area'
} as const;
export type HistoryTask={taskId:string;state:'running'|'completed'|'failed'|'cancelled';progress:number;output?:string;error?:string};

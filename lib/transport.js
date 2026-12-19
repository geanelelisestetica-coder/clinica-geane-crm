import {checksum,csvText} from './core.js';
import {clinicToday} from './suggestions.js';
const omit=(value,keys)=>Object.fromEntries(Object.entries(value).filter(([key])=>!keys.includes(key)));
export function compactPayload(payload){
 const records=payload.records,recordsById=new Map(records.map(r=>[r.id,r])),profiles=payload.workflow.profiles.map(p=>({...omit(p,['suggested_action','all_member_ids']),whatsapp_draft:recordsById.get(p.primary_record_id)?.whatsapp_draft||null}));
 const slim=records.map(r=>omit(r,['original_cells','next_action_context','patient_action','suggested_action','person_version','person_primary_record_id','person_member_ids','person_lists','person_signature','owner_id','pipeline_stage','commercial_result','commercial_result_reason','commercial_result_at','patient_pause','last_contact_on','conversation_count','activity_count','latest_conversation','whatsapp_draft']));
 const dashboard={...payload.workflow.dashboard};for(const key of ['ready','commitments','review','upcoming','waiting','handled','completed','archived'])dashboard[key]=dashboard[key].map(item=>omit(item,['phone','sort_key']));
 return {...payload,transport:'compact-v1',records:slim,relatedRecords:undefined,sources:payload.sources.map(s=>omit(s,['sheet_meta'])),workflow:{...payload.workflow,profiles,dashboard}};
}
export function safeCsvText(rows){return csvText(rows.map(row=>row.map(cell=>{const value=String(cell??'');return /^[\s\u0000-\u001f]*[=+@-]/.test(value)?"'"+value:value;})));}
export async function syncRevision(db){
 // One statement observes every tab in the same database snapshot.
 const [row]=await db`SELECT jsonb_build_object(
  'records',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.records),
  'people',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.people),
  'relationship_profiles',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.relationship_profiles),
  'relationship_procedures',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.relationship_procedures),
  'relationship_quotes',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.relationship_quotes),
  'relationship_cadences',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.relationship_cadences),
  'relationship_tasks',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.relationship_tasks),
  'relationship_appointments',(SELECT jsonb_build_array(count(*),coalesce(max(updated_at)::text,'')) FROM geane_sheet.relationship_appointments),
  'patient_chart_entries',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.patient_chart_entries),
  'patient_chart_requests',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.patient_chart_requests),
  'finance_items',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.finance_items),
  'finance_settings',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.finance_settings),
  'events',(SELECT jsonb_build_array(count(*),coalesce(max(occurred_at)::text,'')) FROM geane_sheet.events),
  'conversations',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.conversations),
  'workflow_events',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.workflow_events),
  'access_events',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.access_events),
  'relationship_events',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.relationship_events),
  'relationship_requests',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.relationship_requests),
  'finance_events',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.finance_events),
  'finance_requests',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.finance_requests),
  'campaigns',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.campaigns),
  'campaign_recipients',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.campaign_recipients),
  'campaign_events',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.campaign_events),
  'campaign_requests',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.campaign_requests),
  'clinic_catalog',(SELECT jsonb_build_array(count(*),coalesce(sum(version),0),coalesce(max(updated_at)::text,'')) FROM geane_sheet.clinic_catalog),
  'clinic_catalog_events',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.clinic_catalog_events),
  'clinic_catalog_requests',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.clinic_catalog_requests),
  'patient_merges',(SELECT jsonb_build_array(count(*),coalesce(max(created_at)::text,'')) FROM geane_sheet.patient_merges),
  'settings',(SELECT version FROM geane_sheet.clinic_settings WHERE id=1),
  'users',(SELECT coalesce(max(updated_at)::text,'') FROM geane_sheet.access_users),
  'sources',(SELECT jsonb_build_array(count(*),max(imported_at)::text) FROM geane_sheet.sources),
  'finance_sources',(SELECT jsonb_build_array(count(*),max(imported_at)::text) FROM geane_sheet.finance_sources)
 ) AS domains`;
 return checksum(JSON.stringify({...row,day:clinicToday()}));
}
export async function originalValues(db,id){if(!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id||'')){const e=new Error('Contato inválido.');e.status=400;throw e;}const rows=await db`SELECT id,source_id,source_row,cells,original_cells,merged_into,next_action,next_action_on::text AS next_action_on,next_action_done FROM geane_sheet.records WHERE person_id=(SELECT person_id FROM geane_sheet.records WHERE id=${id}::uuid) ORDER BY source_row NULLS LAST`;const record=rows.find(r=>r.id===id.toLowerCase());if(!record){const e=new Error('Contato não encontrado.');e.status=404;throw e;}return {record,relatedRecords:rows.filter(r=>r.merged_into)};}

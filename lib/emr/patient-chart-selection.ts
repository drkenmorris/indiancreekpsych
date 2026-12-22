// Read only the requested chart and reject any inconsistent patient binding before rendering.
export async function readPatientChart<P extends {id:string},R extends {patient_id:string},I>(id:string,request:typeof fetch=fetch):Promise<{patient:P;records:R[];intake:I|null}>{
 const [chartResponse,recordResponse]=await Promise.all([
  request('/api/emr/patients?id='+encodeURIComponent(id),{cache:'no-store'}),
  request('/api/emr/dsm-records?patient='+encodeURIComponent(id),{cache:'no-store'}),
 ]);
 const chart=await chartResponse.json(),records=await recordResponse.json();
 if(!chartResponse.ok||!recordResponse.ok)throw Error(chart.error||records.error||'Patient chart unavailable.');
 if(!Array.isArray(chart.patients)||chart.patients.length!==1||chart.patients[0]?.id!==id||!Array.isArray(records.records)||records.records.some((record:R)=>record?.patient_id!==id))throw Error('Patient identity mismatch; no chart or assessment data was opened.');
 return {patient:chart.patients[0],records:records.records,intake:chart.intake??null};
}
export function patientChartUrl(url:string,id:string|null){
 const next=new URL(url),previous=next.searchParams.get('patient');
 if(id===null)next.searchParams.delete('patient');else next.searchParams.set('patient',id);
 if(previous!==id){next.searchParams.delete('review');next.hash='';}
 return next.pathname+next.search+next.hash;
}
// Undefined is initial verification; null is explicit new-chart mode. Empty is an invalid supplied target.
export function canSavePatientChart(target:string|null|undefined,selectedId:string|null):boolean{
 return target===null?selectedId===null:typeof target==='string'&&target.length>0&&target===selectedId;
}

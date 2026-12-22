import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readPatientChart,patientChartUrl} from '../lib/emr/patient-chart-selection.ts';
const a='00000000-0000-4000-8000-000000000401',b='00000000-0000-4000-8000-000000000402';
const mock=(patient=a,recordPatient=a)=>async(url,settings)=>{
 assert.equal(settings.cache,'no-store');
 if(url==='/api/emr/patients?id='+a)return Response.json({patients:[{id:patient}],intake:{status:'draft'}});
 if(url==='/api/emr/dsm-records?patient='+a)return Response.json({records:[{id:'synthetic-record',patient_id:recordPatient}]});
 throw Error('Unexpected directory or patient request: '+url);
};
test('exact linked chart loads without directory pagination and retains only its records',async()=>{
 const result=await readPatientChart(a,mock());assert.equal(result.patient.id,a);assert.equal(result.records[0].patient_id,a);assert.equal(result.intake.status,'draft');
});
test('a different patient response is rejected',async()=>assert.rejects(readPatientChart(a,mock(b)),/identity mismatch/));
test('a record belonging to another patient is rejected',async()=>assert.rejects(readPatientChart(a,mock(a,b)),/identity mismatch/));
test('failure does not fall back to another chart',async()=>assert.rejects(readPatientChart(a,async()=>Response.json({error:'Unavailable'},{status:404})),/Unavailable/));
test('selecting another patient updates the sidebar URL, clears old review target, and preserves unrelated parameters',()=>{
 const next=patientChartUrl('https://fictional.example/emr/patients?patient='+a+'&review=emr-intake-medication-review&embedded=1#old',b);
 assert.equal(next,'/emr/patients?patient='+b+'&embedded=1');
 assert.equal(patientChartUrl('https://fictional.example'+next,null),'/emr/patients?embedded=1');
 assert.equal(patientChartUrl('https://fictional.example/emr/patients?patient='+a+'&review=emr-intake-medication-review',a),'/emr/patients?patient='+a+'&review=emr-intake-medication-review');
});
test('direct chart links are absent from the central header and retained in the shared left sidebar',()=>{
 const p=readFileSync('app/emr/PatientRepository.tsx','utf8'),s=readFileSync('app/emr/navigation/EmrNavigationShell.tsx','utf8'),l=readFileSync('app/emr/navigation/links.ts','utf8');
 const header=p.match(/<header>[\s\S]*?<\/header>/)?.[0];assert.ok(header);assert.doesNotMatch(header,/<nav>|<Link/);
 const aside=s.match(/<aside className="emrPageSidebar"[\s\S]*?<\/aside>/)?.[0];assert.ok(aside);assert.match(aside,/patientRecordToolLinks\(patient\)/);assert.match(aside,/Main EMR modules/);
 for(const label of ['Manage Treatment Planner','Group sessions and attendance','Manage shared Strengths / Challenges table','Account','Assessment library','Patient intake records','Assign assessments'])assert.ok(l.includes("['"+label+"'"));
});

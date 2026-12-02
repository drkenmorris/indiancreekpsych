import assert from 'node:assert/strict';
import {createHmac, randomBytes} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import {createClient} from '@supabase/supabase-js';
import {createServerClient} from '@supabase/ssr';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.EMR_BROWSER_MODULE).href);
const url=process.env.API_URL, key=process.env.ANON_KEY;
assert.equal(url,'http://127.0.0.1:54321');
const localAdmin=createClient(url,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const password=randomBytes(24).toString('hex')+'aA1!';
function checked(result,label){
  assert.ok(!result.error,label+' failed ('+(result.error?.code||result.error?.status||'unknown')+')');
  return result.data;
}
function session(){
  const jar=new Map();
  const client=createServerClient(url,key,{cookies:{
    getAll:()=>Array.from(jar,([name,value])=>({name,value})),
    setAll:items=>{for(const {name,value} of items){if(value)jar.set(name,value);else jar.delete(name);}}
  }});
  return {client,cookie:()=>Array.from(jar,([name,value])=>name+'='+value).join('; '),
    browserCookies:origin=>Array.from(jar,([name,value])=>({name,value,url:origin}))};
}
async function account(name,registration_type){
  const email=name+'@example.com';
  // Confirmed fictional identity bootstrap only; no signup email sent.
  const {user}=checked(await localAdmin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:'Fictional '+name,registration_type}}),'local fixture creation');
  const s=session();
  checked(await s.client.auth.signInWithPassword({email,password}),'real password sign-in');
  assert.equal(checked(await s.client.auth.getUser(),'real user verification').user.id,user.id);
  assert.equal(checked(await s.client.auth.mfa.getAuthenticatorAssuranceLevel(),'initial AAL').currentLevel,'aal1');
  return {...s,id:user.id};
}
function totp(secret){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits=0,value=0; const bytes=[];
  for(const char of secret.toUpperCase().replace(/=+$/,'')){
    const n=alphabet.indexOf(char); assert.ok(n>=0,'Invalid local TOTP secret');
    value=(value<<5)|n;bits+=5;
    if(bits>=8){bits-=8;bytes.push((value>>bits)&255);}
  }
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();
  return String((digest.readUInt32BE(digest[digest.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
const a=await account('emr-local-patient-a','patient'), b=await account('emr-local-patient-b','patient');
for(const p of [a,b]){
  assert.equal(checked(await p.client.rpc('complete_registration'),'patient activation'),'patient');
}
const draft=checked(await a.client.from('patient_intakes').insert({patient_id:a.id,status:'draft',answers:{full_name:'Fictional Patient A',counseling_reason:'Fictional local concern'}}).select('patient_id,version,status,submitted_at').single(),'actual patient draft save');
assert.equal(draft.version,1);assert.equal(draft.status,'draft');assert.equal(draft.submitted_at,null);
const hidden=checked(await b.client.from('patient_intakes').select('patient_id').eq('patient_id',a.id),'cross-patient read');
assert.equal(hidden.length,0);
const admin=await account('emr-local-clinician','guest');
// Bootstrap only the fictional local administrator role. All subsequent
// authorization checks use real issued access tokens, never forged claims.
assert.match(admin.id,/^[a-f0-9-]{36}$/);
execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-c',
  "BEGIN; SET LOCAL session_replication_role=replica; UPDATE public.profiles SET account_type='admin' WHERE id='"+admin.id+"'; COMMIT;"],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'ignore'});
assert.equal(checked(await admin.client.from('profiles').select('account_type').eq('id',admin.id).single(),'admin fixture role').account_type,'admin');
assert.equal(checked(await admin.client.from('patient_intakes').select('patient_id').eq('patient_id',a.id),'AAL1 admin isolation').length,0);
// NextRequest canonicalizes loopback IPs to localhost. Use the same
// browser-facing hostname for the URL and Origin, without weakening
// the application's exact same-origin authorization check.
const port=39116, origin='http://localhost:'+port;
// Next dev does not serve Vercel's Python function. The production
// workflow adapter already targets port 3000 in local mode. Serve the
// real handler there, using only the disposable local Supabase.
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,url);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,key);
assert.ok(!process.env.VERCEL_ENV&&!process.env.VERCEL_URL);
const engine=spawn('python3',['-u','-c',[
  'from http.server import ThreadingHTTPServer',
  'from api.emr_engine import handler',
  'server=ThreadingHTTPServer(("127.0.0.1",3000),handler)',
  'print("LOCAL_ENGINE_READY",flush=True)',
  'server.serve_forever()'
].join('\n')],{stdio:['ignore','pipe','inherit'],env:process.env});
const engineReady=new Promise(resolve=>{
  engine.stdout.on('data',chunk=>{if(chunk.toString().includes('LOCAL_ENGINE_READY'))resolve(true);});
  engine.once('error',()=>resolve(false));
  engine.once('exit',()=>resolve(false));
});
const app=spawn('npm',['run','dev','--','--hostname','127.0.0.1','--port',String(port)],{stdio:'ignore',env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'}});
const route=origin+'/api/emr/bps-intake';
const req=(s,path=route)=>fetch(path,{headers:s?{cookie:s.cookie()}:{}});
let browser;
try{
  assert.ok(await Promise.race([engineReady,new Promise(resolve=>{const timer=setTimeout(()=>resolve(false),15000);timer.unref();})]),'Real local Python workflow engine did not bind port 3000');
  let ready=false;
  for(let i=0;i<90;i++){
    try{const response=await fetch(route,{signal:AbortSignal.timeout(5000)});if(response.status===403){ready=true;break;}}catch{}
    if(app.exitCode!==null)break;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  assert.ok(ready,'Local application did not become ready with protected API');
  assert.equal((await req(admin)).status,403,'AAL1 admin must be denied by actual BPS HTTP handler');
  assert.equal((await req(a)).status,403,'Patient must be denied by actual BPS HTTP handler');
  const factor=checked(await admin.client.auth.mfa.enroll({factorType:'totp',friendlyName:'Local fictional TOTP'}),'actual TOTP enrollment');
  const challenge=checked(await admin.client.auth.mfa.challenge({factorId:factor.id}),'actual TOTP challenge');
  checked(await admin.client.auth.mfa.verify({factorId:factor.id,challengeId:challenge.id,code:totp(factor.totp.secret)}),'actual TOTP verification');
  assert.equal(checked(await admin.client.auth.mfa.getAuthenticatorAssuranceLevel(),'verified AAL').currentLevel,'aal2');
  assert.equal(checked(await admin.client.from('patient_intakes').select('patient_id').eq('patient_id',a.id),'AAL2 intake authorization').length,1);
  assert.equal((await req(admin)).status,400,'Verified AAL2 administrator must reach protected route validation');
  const chart=checked(await admin.client.from('clinical_patients').select('id,account_id').eq('account_id',a.id).is('directory_deleted_at',null).single(),'explicit local chart link');
  // Exercise the actual Next -> Python -> local Supabase path before
  // opening the original browser forms. No fake bootstrap or route mocks.
  const workflowUrl=origin+'/api/emr/workflow';
  const bootstrap=await fetch(workflowUrl,{method:'POST',headers:{cookie:admin.cookie(),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({path:'/api/bootstrap',method:'GET',body:null,patientId:chart.id,expectedRevision:0})});
  assert.equal(bootstrap.status,200,'Real authenticated Python workflow bootstrap');
  const boot=await bootstrap.json();
  assert.equal(boot.value.patients.length,1);
  assert.equal(boot.value.patients[0].id,chart.id);
  assert.ok(Array.isArray(boot.value.biopsychosocial_symptoms.symptoms));
  console.log('Actual Next workflow proxy and Python engine bootstrap verified on isolated local Supabase.');
  const response=await req(admin,route+'?patient='+chart.id);
  assert.equal(response.status,200,'Actual BPS source HTTP readback');
  const body=await response.json();
  assert.equal(body.patientId,chart.id);
  assert.equal(body.source.accountId,a.id);
  assert.equal(body.source.status,'draft');
  assert.equal(body.source.version,1);
  assert.equal(body.source.submittedAt,null);
  assert.equal(body.reviews.length,0);
  console.log('Real local password sessions, TOTP AAL2, patient draft isolation and protected BPS HTTP source readback passed. Not browser, final intake submission or hosted acceptance.');

  // The following uses only the actual patient session and normal
  // database triggers; never bootstrap a submitted source with SQL.
  const incomplete=await a.client.from('patient_intakes').update({status:'submitted'}).eq('patient_id',a.id).eq('version',draft.version).select().single();
  assert.ok(incomplete.error,'Incomplete draft must not become a submitted intake');
  const today=new Date().toISOString().slice(0,10), name='Fictional Patient A';
  // Patient A exercises the revised packet through actual authenticated storage;
  // patient B below exercises the revised patient-facing wizard end to end.
  const clinicalContext={family_household:'LOCAL-CONTEXT-HOUSEHOLD',social_supports:'LOCAL-CONTEXT-SUPPORTS',education_history:'LOCAL-CONTEXT-EDUCATION',employment_history:'LOCAL-CONTEXT-EMPLOYMENT',military_history:'LOCAL-CONTEXT-MILITARY',cultural_spiritual_factors:'LOCAL-CONTEXT-CULTURE',strengths_interests:'LOCAL-CONTEXT-STRENGTHS'};
  const complete={
    ...clinicalContext,
    legal_packet_version:'2026-11-29-directory-context-1',
    legal_routing_answers:JSON.stringify({version:'1.0.0',answers:{telehealth:'No',electronic:'No',minor:'No',representative:'No',release:'No',part2:'No',sud_notes:'No',psychotherapy_notes:'No'}}),
    full_name:name,date_of_birth:'1990-01-01',address:'1 Example St',city:'Example',state:'KS',postal_code:'66000',phone:'5550100',email:'emr-local-patient-a@example.com',
    insurance_coverage:'self-pay',insurance_notes:'LOCAL-INSURANCE-ONLY',
    emergency_contact_name:'Fictional Contact',emergency_contact_relationship:'Friend',emergency_contact_phone:'5550101',emergency_contact_permission:'Yes',
    counseling_reason:'Fictional local concern',functional_impact:'Moderately',counseling_goals:'Fictional local goal',
    prior_mental_health_treatment:'No',medications_current:'LOCAL-MEDICATION-ONLY',medication_allergy_status:'Medication allergies reported',medication_allergy_notes:'LOCAL-ALLERGY-ONLY',trauma_history:'LOCAL-TRAUMA-ONLY',
    suicidal_thoughts_current:'No',suicidal_plan_current:'No',homicidal_thoughts_current:'No',abuse_neglect_current:'No',weapons_access:'No',
    comm_phone_calls:'No',comm_voicemail:'No',comm_text:'No',comm_email:'No',comm_portal:'Yes',comm_mail:'No',
    treatment_consent:'Yes, I consent to outpatient counseling',treatment_signature:name,treatment_signature_date:today,
    financial_review:'I reviewed this information',financial_signature:name,financial_signature_date:today,
    npp_received:'Yes',npp_signature:name,npp_signature_date:today,
    information_accuracy:'Yes',electronic_signature_consent:'Yes',patient_signature:name,patient_signature_date:today,
    roi_authorize:'No',psych_notes_authorize:'No',part2_authorize:'No',sud_notes_authorize:'No'
  };
  // Direct authenticated data-layer save, not page-by-page browser
  // completion. Do not manufacture completed_pages flags.
  const filled=checked(await a.client.from('patient_intakes').update({answers:complete,status:'draft'}).eq('patient_id',a.id).eq('version',draft.version).select('version,status,submitted_at').single(),'actual populated intake draft save');
  assert.equal(filled.version,draft.version+1);assert.equal(filled.status,'draft');
  const submitted=checked(await a.client.from('patient_intakes').update({status:'submitted'}).eq('patient_id',a.id).eq('version',filled.version).select('version,status,submitted_at,updated_at').single(),'actual patient submission');
  assert.equal(submitted.version,filled.version+1);assert.equal(submitted.status,'submitted');assert.ok(Number.isFinite(Date.parse(submitted.submitted_at)));
  const locked=await a.client.from('patient_intakes').update({answers:{...complete,counseling_reason:'Changed after submission'}}).eq('patient_id',a.id).eq('version',submitted.version).select().single();
  assert.ok(locked.error,'Submitted intake must remain immutable');
  assert.equal(checked(await b.client.from('patient_intakes').select('patient_id').eq('patient_id',a.id),'submitted intake isolation').length,0);
  const chartUrl=route+'?patient='+chart.id;
  const openedResponse=await req(admin,chartUrl);
  assert.equal(openedResponse.status,200,'Submitted linked BPS source');
  const opened=await openedResponse.json();
  assert.equal(opened.patientId,chart.id);assert.equal(opened.source.accountId,a.id);
  assert.equal(opened.source.status,'submitted');assert.equal(opened.source.version,submitted.version);
  assert.equal(Date.parse(opened.source.submittedAt),Date.parse(submitted.submitted_at));
  assert.equal(Date.parse(opened.source.updatedAt),Date.parse(submitted.updated_at));
  assert.equal(opened.source.questionnairePacketVersion,complete.legal_packet_version);
  assert.equal(opened.sections.length,21);assert.equal(new Set(opened.sections.map(x=>x.title)).size,21);
  assert.equal(opened.unmappedKeys.length,0);assert.equal(opened.reviews.length,0);
  const hiddenValues=['LOCAL-INSURANCE-ONLY','LOCAL-MEDICATION-ONLY','LOCAL-ALLERGY-ONLY','LOCAL-TRAUMA-ONLY'];
  for(const value of hiddenValues)assert.ok(!JSON.stringify(opened).includes(value),'Protected source value crossed BPS boundary');
  const summaryUrl=chartUrl+'&summary=1';
  const summaryBefore=await req(admin,summaryUrl);
  assert.equal(summaryBefore.status,200);assert.equal((await summaryBefore.json()).currentVersionReviewed,false);
  const notes={presenting:'Fictional independent observation for local acceptance only',treatment:'',medical:'',safety:'',family:'',goals:'',limitations:''};
  const payload={patientId:chart.id,sourceAccountId:a.id,sourceVersion:opened.source.version,sourceStatus:opened.source.status,sourceUpdatedAt:opened.source.updatedAt,sourceSubmittedAt:opened.source.submittedAt,sourceAnswerFingerprint:opened.source.answerFingerprint,reviewed:true,notes};
  const post=(actor,data,requestOrigin=origin)=>fetch(route,{method:'POST',headers:{cookie:actor.cookie(),origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await post(admin,payload,'http://untrusted.example.com')).status,403,'AAL2 administrator cross-origin POST must be denied');
  assert.equal((await post(a,payload)).status,403,'Patient cannot attest clinician review');
  assert.equal((await post(admin,{...payload,sourceVersion:filled.version})).status,409,'Stale source cannot be reviewed');
  assert.equal((await post(admin,{...payload,sourceAccountId:b.id})).status,409,'Wrong patient source cannot be reviewed');
  // Exercise the real rendered clinician form, not a mocked DOM or an
  // API-only positive save. The browser receives the genuine local
  // AAL2 session established above; this is not a browser login test.
  browser=await chromium.launch({headless:true});
  async function browserContext(actor){
    const context=await browser.newContext();
    // No browser request may reach hosted systems or external services.
    await context.route('**/*',request=>{
      const target=new URL(request.request().url());
      return [origin,url].includes(target.origin)?request.continue():request.abort();
    });
    await context.addCookies(actor.browserCookies(origin));
    return context;
  }
  const clinicianContext=await browserContext(admin);
  const page=await clinicianContext.newPage();
  page.setDefaultTimeout(30000);
  const reviewUrl=origin+'/emr/bps-intake?patient='+chart.id;
  const sourceNav=page.getByRole('navigation',{name:'Original seven-page biopsychosocial forms'});
  assert.equal((await page.goto(reviewUrl)).status(),200,'Rendered clinician reconciliation');
  await page.getByText('Sections audited: 21/21',{exact:false}).waitFor();
  await page.getByText('Submitted intake (immutable source)',{exact:true}).waitFor();
  await page.getByText('Fictional local concern',{exact:true}).waitFor({state:'attached'});
  assert.equal(await sourceNav.getByRole('link').count(),7);
  const prepare=page.getByRole('button',{name:'Prepare clinician-reviewed BPS intake draft'});
  await prepare.click();
  const saveButton=page.getByRole('button',{name:'Save reviewed BPS history snapshot'});
  assert.ok(await saveButton.isDisabled(),'Unattested or empty review cannot be saved');
  const noteFields=page.locator('article[aria-label="Intake biopsychosocial reconciliation"] form textarea');
  assert.equal(await noteFields.count(),7,'Seven separate clinician note domains');
  await noteFields.first().fill(notes.presenting);
  await page.getByRole('checkbox',{name:/I reviewed this intake/i}).check();
  assert.ok(await saveButton.isEnabled(),'Documented and attested fictional review enables save');
  const [savedResponse]=await Promise.all([
    page.waitForResponse(r=>r.url()===route&&r.request().method()==='POST'),
    saveButton.click()
  ]);
  await page.getByText('snapshot saved AND independently verified',{exact:false}).waitFor();
  console.log('Rendered local Chromium clinician review submitted through actual protected application and verified by UI.');
  assert.equal(savedResponse.status(),201,'Actual clinician BPS HTTP save from rendered UI');
  const saved=await savedResponse.json();
  assert.equal(saved.saved,true);assert.equal(saved.unsigned,true);assert.equal(saved.diagnosisCreated,false);
  assert.match(saved.id,/^[a-f0-9-]{36}$/);
  // A separate protected GET must independently see the persisted
  // unsigned review. This is HTTP readback, not browser reopen.
  const reopenedResponse=await req(admin,chartUrl);
  assert.equal(reopenedResponse.status,200);
  const reopened=await reopenedResponse.json();
  assert.equal(reopened.reviews.length,1);
  const review=reopened.reviews[0];
  assert.equal(review.id,saved.id);assert.equal(review.source_version,submitted.version);assert.equal(review.source_status,'submitted');
  assert.equal(review.clinician_note_domains_complete,true);assert.equal(review.current_source_snapshot_verified,true);
  assert.deepEqual(review.clinician_notes,notes);
  assert.equal(review.clinical_answers.counseling_reason,complete.counseling_reason);
  for(const [key,value] of Object.entries(clinicalContext))assert.equal(review.clinical_answers[key],value,'Revised packet clinical snapshot preserves '+key);
  console.log('Revised questionnaire seven clinical context fields independently read back from immutable clinician review.');
  for(const value of hiddenValues)assert.ok(!JSON.stringify(reopened).includes(value),'Protected source value crossed persisted BPS boundary');
  const summaryAfter=await req(admin,summaryUrl);
  assert.equal(summaryAfter.status,200);assert.equal((await summaryAfter.json()).currentVersionReviewed,true);
  assert.equal((await post(admin,payload)).status,409,'Duplicate version review must be rejected');
  assert.equal((await req(b,chartUrl)).status,403,'Other patient must not access clinician history');
  console.log('Real local patient submission and immutable receipt, 21-section BPS API mapping, clinician HTTP save and independent history readback passed.');
  // Reload rather than relying on the previous in-memory React state.
  await page.reload();
  await page.getByText('Sections audited: 21/21',{exact:false}).waitFor();
  await page.locator('summary').filter({hasText:'Previously saved immutable clinician reviews (1)'}).click();
  await page.getByText(notes.presenting,{exact:true}).waitFor();
  assert.equal(await prepare.count(),0,'Previously saved source cannot be reviewed again');
  for(const value of hiddenValues)assert.ok(!(await page.locator('body').textContent()).includes(value),'Protected source leaked into rendered BPS');
  // Visit the exact original forms using the patient-scoped links.
  // Each original form must render, save exactly one record, and reopen.
  const forms=[
    ['symptoms','biopsychosocial_symptoms'],
    ['treatment_history','biopsychosocial_treatment_history'],
    ['medications','biopsychosocial_medication'],
    ['family_origin','biopsychosocial_family_origin'],
    ['medical_substance','biopsychosocial_medical_substance'],
    ['developmental_personal','biopsychosocial_developmental_personal'],
    ['trauma_history','biopsychosocial_trauma_history']
  ];
  for(const [subpage,action] of forms){
    await page.goto(reviewUrl);
    const matching=sourceNav.locator('a[href*="bps_page='+subpage+'"]');
    assert.equal(await matching.count(),1,'One original form link per subpage');
    await matching.click();
    // Wait for the real form and report its page key only; never dump
    // the chart, token, or patient data into CI logs.
    await page.locator('form[data-action="'+action+'"]').waitFor({state:'visible'});
    console.log('Original BPS form rendered: '+subpage);
    const current=new URL(page.url());
    assert.equal(current.searchParams.get('patient'),chart.id);
    assert.equal(current.searchParams.get('bps_page'),subpage);
    await page.locator('[data-bps-page="'+subpage+'"][aria-current="page"]').waitFor();
    // The original form must actually receive the linked website source, not
    // merely render and accept an independent clinician-entered test value.
    const overlay=page.locator('section[aria-label="Patient intake context in original biopsychosocial workspace"]');
    await overlay.getByRole('heading',{name:'Linked patient intake — BPS source context',exact:true}).waitFor({state:'visible'});
    await overlay.getByText('Patient-reported submitted intake · source version '+submitted.version+' ·',{exact:false}).waitFor({state:'visible'});
    const context=overlay.locator('section[aria-label="Source context for selected original BPS page"]');
    await context.getByText('not a clinician finding or form entry',{exact:false}).waitFor({state:'visible'});
    assert.equal(await overlay.locator(':scope > details > ol > li').count(),21);
    if(subpage==='symptoms'){
      await context.getByText(complete.counseling_reason,{exact:true}).waitFor({state:'visible'});
    }
    if(subpage==='family_origin'){
      for(const key of ['family_household','social_supports'])await context.getByText(clinicalContext[key],{exact:true}).waitFor({state:'visible'});
    }
    if(subpage==='developmental_personal'){
      for(const key of ['education_history','employment_history','military_history','cultural_spiritual_factors','strengths_interests'])await context.getByText(clinicalContext[key],{exact:true}).waitFor({state:'visible'});
    }
    for(const value of hiddenValues)assert.ok(!(await overlay.textContent()).includes(value),'Protected source leaked into original BPS '+subpage);
    const expectedReconciliation={
      treatment_history:['emr-intake-treatment-history-review'],
      medications:['emr-intake-medication-review','emr-intake-allergy-review'],
      medical_substance:['emr-intake-medical-review'],
      trauma_history:['emr-intake-trauma-review']
    }[subpage]??[];
    const links=context.getByRole('navigation',{name:'Dedicated reconciliation for selected original BPS page'}).getByRole('link');
    assert.equal(await links.count(),expectedReconciliation.length,'Exact dedicated reconciliation destinations for '+subpage);
    // Follow each real link in Chromium and wait for the protected chart
    // reconciliation module. No writes or synthetic reconciliation here.
    for(let index=0;index<expectedReconciliation.length;index++){
      const anchor=expectedReconciliation[index];
      const destination=new URL(await links.nth(index).getAttribute('href'),origin);
      assert.equal(destination.origin,origin);
      assert.equal(destination.pathname,'/emr/patients');
      assert.equal(destination.searchParams.get('patient'),chart.id);
      assert.equal(destination.searchParams.get('review'),anchor);
      assert.equal(destination.hash,'#'+anchor);
      await links.nth(index).click();
      await page.locator('#'+anchor).waitFor({state:'visible'});
      const landed=new URL(page.url());
      assert.equal(landed.pathname,'/emr/patients');
      assert.equal(landed.searchParams.get('patient'),chart.id);
      assert.equal(landed.searchParams.get('review'),anchor);
      await page.goto(current.href);
      await page.locator('form[data-action="'+action+'"]').waitFor({state:'visible'});
      await overlay.getByRole('heading',{name:'Linked patient intake — BPS source context',exact:true}).waitFor({state:'visible'});
    }
    console.log('Original BPS linked 21-section source and chart-scoped reconciliation navigation verified: '+subpage);
    // Save a distinct fictional value via the actual original form.
    // Independent protected chart reads bracket each UI write.
    const readChart=async()=>{
      const response=await fetch(workflowUrl,{method:'POST',headers:{cookie:admin.cookie(),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({path:'/api/chart?patient='+chart.id,method:'GET',body:null,patientId:chart.id,expectedRevision:0})});
      assert.equal(response.status,200,'Independent original chart read');
      const result=await response.json();
      assert.equal(result.value.patient.id,chart.id);
      assert.ok(Array.isArray(result.value.records));
      return result;
    };
    const before=await readChart();
    const form=page.locator('form[data-action="'+action+'"]');
    const marker=subpage==='medications'?'sertraline 50 MG Oral Tablet [Zoloft]':'Fictional local original BPS '+subpage;
    let verifyRecord, verifyReopened;
    if(subpage==='symptoms'){
      const choice=form.locator('input[type="checkbox"]').first();
      const key=await choice.getAttribute('name'), value=await choice.getAttribute('value');
      assert.ok(key&&value);
      await choice.check();
      verifyRecord=record=>assert.equal(record.ratings[key],value);
      verifyReopened=async()=>assert.ok(await page.locator('form[data-action="'+action+'"] input[type="checkbox"]').first().isChecked());
    }else if(subpage==='treatment_history'){
      await form.locator('select[name="setting"]').selectOption('Outpatient');
      await form.locator('textarea[name="reason"]').fill(marker);
      verifyRecord=record=>{assert.equal(record.setting,'Outpatient');assert.equal(record.reason,marker);};
      verifyReopened=async()=>{
        const entry=page.locator('article.record').filter({hasText:marker}).filter({has:page.locator('[data-edit-treatment-history]')});
        await entry.waitFor({state:'visible'});
        await entry.locator('[data-edit-treatment-history]').click();
        assert.equal(await page.locator('form[data-action="'+action+'"] textarea[name="reason"]').inputValue(),marker);
      };
    }else if(subpage==='medications'){
      const lookup=form.getByRole('button',{name:'Search medication catalog',exact:true});
      const medication=form.locator('input[name="medication"]');
      const dosage=form.locator('input[name="dosage"]');
      assert.equal(await lookup.getAttribute('aria-expanded'),'false');
      await lookup.click();
      await form.getByText('Enter at least two letters of a brand or generic name to search.',{exact:true}).waitFor();
      assert.equal(await lookup.getAttribute('aria-expanded'),'true');
      await lookup.click();
      assert.equal(await lookup.getAttribute('aria-expanded'),'false');
      await dosage.fill('Fictional amount');
      await medication.fill('Zoloft');
      await form.getByRole('button',{name:'sertraline 100 MG Oral Tablet [Zoloft]',exact:true}).waitFor();
      await form.getByRole('button',{name:marker,exact:true}).click();
      assert.equal(await medication.inputValue(),marker);
      assert.equal(await dosage.inputValue(),'Fictional amount');
      assert.equal(await lookup.getAttribute('aria-expanded'),'false');
      console.log('Original BPS medication catalog: visible lookup, multiple strengths and unchanged reported amount verified.');
      verifyRecord=record=>{assert.equal(record.medication,marker);assert.equal(record.dosage,'Fictional amount');};
      verifyReopened=async()=>{
        const entry=page.locator('article.record').filter({hasText:marker}).filter({has:page.locator('[data-edit-medication]')});
        await entry.waitFor({state:'visible'});
        await entry.locator('[data-edit-medication]').click();
        assert.equal(await page.locator('form[data-action="'+action+'"] input[name="medication"]').inputValue(),marker);
        assert.equal(await page.locator('form[data-action="'+action+'"] input[name="dosage"]').inputValue(),'Fictional amount');
      };
    }else{
      const details=form.locator('details').filter({has:page.locator('textarea')}).first();
      if(!(await details.getAttribute('open')!==null))await details.locator('summary').click();
      const field=details.locator('textarea').first();
      const key=await field.getAttribute('name');
      assert.ok(key,'Original clinical note must have a persisted field name');
      await field.fill(marker);
      verifyRecord=record=>assert.equal(record.notes[key],marker);
      verifyReopened=async()=>{
        const reopenedForm=page.locator('form[data-action="'+action+'"]');
        const reopenedField=reopenedForm.locator('textarea[name="'+key+'"]');
        await reopenedField.waitFor({state:'attached'});
        assert.equal(await reopenedField.inputValue(),marker);
      };
    }
    const [formSave]=await Promise.all([
      page.waitForResponse(r=>{
        if(r.url()!==workflowUrl||r.request().method()!=='POST')return false;
        try{const p=r.request().postDataJSON();return p.path==='/api/save'&&p.body?.action===action;}catch{return false;}
      }),
      form.locator('button[type="submit"]').click()
    ]);
    assert.equal(formSave.status(),200,'Original form save: '+subpage);
    const receipt=await formSave.json();
    assert.equal(receipt.revision,before.revision+1,'Exactly one original-form revision advanced');
    // Wait for the actual save handler to finish its chart reload.
    // production.js translates the prototype's local-save text to the central-record acknowledgement.
    await page.locator('#status').filter({hasText:'Saved '+action+' to the central patient record. The immutable snapshot is available in record history.'}).waitFor();
    const after=await readChart();
    assert.equal(after.revision,receipt.revision);
    const previousIds=new Set(before.value.records.map(r=>r.id));
    const newRecords=after.value.records.filter(r=>!previousIds.has(r.id));
    assert.equal(newRecords.length,1,'Exactly one new original-form record');
    assert.equal(newRecords[0].kind,action);
    verifyRecord(newRecords[0]);
    for(const old of before.value.records)assert.deepEqual(after.value.records.find(r=>r.id===old.id),old,'Previous records remain immutable');
    await page.reload();
    await page.locator('form[data-action="'+action+'"]').waitFor({state:'visible'});
    assert.equal(new URL(page.url()).searchParams.get('patient'),chart.id);
    await verifyReopened();
    console.log('Original BPS form saved, independently read back and reopened: '+subpage);
  }
  const otherContext=await browserContext(b);
  const otherPage=await otherContext.newPage();
  await otherPage.goto(reviewUrl);
  assert.equal(await otherPage.locator('article[aria-label="Intake biopsychosocial reconciliation"]').count(),0);
  assert.ok(!(await otherPage.locator('body').textContent()).includes(notes.presenting),'Patient browser saw clinician history');
  assert.equal((await otherPage.request.get(chartUrl)).status(),403);
  // A second, initially empty fictional patient completes the first
  // 21 actual website pages. No database answer or completed_pages
  // fixture writes for this patient. Hosted acceptance remains separate.
  const patientPage=otherPage;
  const intakeUrl=origin+'/patient/intake';
  assert.equal((await patientPage.goto(intakeUrl)).status(),200);
  const tabs=patientPage.getByRole('tablist',{name:'Intake sections'});
  await tabs.waitFor({state:'visible'});
  assert.equal(await tabs.getByRole('tab').count(),21);
  const patientForm=patientPage.locator('.intakeWizard');
  const savePage=patientPage.getByRole('button',{name:'Save page',exact:true});
  const readPatient=async()=>checked(await b.client.from('patient_intakes').select('patient_id,version,status,answers,completed_pages,submitted_at').eq('patient_id',b.id).maybeSingle(),'independent patient browser draft readback');
  assert.equal(await readPatient(),null,'Second fictional patient has no pre-seeded intake');
  assert.ok(await savePage.isDisabled(),'Empty demographics cannot be saved');
  const fill=async(label,value)=>patientForm.getByLabel(label,{exact:true}).fill(value);
  // Native select options are descendants of the wrapping label. Match the
  // label's question text, then the single actual select (strict locator).
  const selectField=label=>patientForm.locator('fieldset.intakeSectionCard label').filter({hasText:label}).locator('select');
  const select=async(label,value)=>selectField(label).selectOption(value);
  const tab=number=>tabs.getByRole('tab',{name:String(number),exact:true});
  const pickRemaining=async()=>{
    for(const field of await patientForm.locator('fieldset.intakeSectionCard select').all()){
      if(!(await field.inputValue())&&await field.isEnabled()){
        const options=await field.locator('option').evaluateAll(items=>items.filter(o=>o.value&&!o.disabled).map(o=>o.value));
        assert.ok(options.length>0,'Rendered select must offer an answer');
        await field.selectOption(options[0]);
      }
    }
  };
  const saveAndReopen=async(number,expected)=>{
    const before=await readPatient();
    await savePage.click({timeout:15000});
    await patientPage.getByRole('status').filter({hasText:'Draft saved securely.'}).waitFor();
    const after=await readPatient();
    assert.equal(after.patient_id,b.id);
    assert.equal(after.status,'draft');
    assert.equal(after.submitted_at,null);
    assert.equal(after.version,(before?.version??0)+1);
    assert.deepEqual([...after.completed_pages].sort((x,y)=>x-y),Array.from({length:number},(_,i)=>i+1));
    for(const [key,value] of Object.entries(expected))assert.equal(after.answers[key],value);
    for(const [key,value] of Object.entries(before?.answers??{}))assert.equal(after.answers[key],value,'Previously saved page answer preserved: '+key);
    await patientPage.reload();
    await tabs.waitFor({state:'visible'});
    await tab(number===1?2:1).click();
    assert.equal(await tab(number).getAttribute('data-page-status'),'saved');
    await tab(number).click();
    console.log('Patient website page saved, independently read back and reopened: '+number);
  };
  await fill('Full legal name *','Fictional Browser Patient B');
  await fill('Date of birth *','1992-01-01');
  await fill('Street address *','2 Example St');
  await fill('City *','Example');
  await fill('State *','KS');
  await fill('ZIP code *','66000');
  await fill('Phone number *','5550102');
  await fill('Contact email *','emr-local-patient-b@example.com');
  await pickRemaining();
  await saveAndReopen(1,{full_name:'Fictional Browser Patient B',email:'emr-local-patient-b@example.com',legal_packet_version:'2026-11-29-directory-context-1'});
  assert.equal(await patientForm.getByLabel('Full legal name *',{exact:true}).inputValue(),'Fictional Browser Patient B');
  await tab(2).click();
  await fill('Emergency contact name *','Fictional Browser Contact');
  await fill('Relationship to you *','Friend');
  await fill('Emergency contact phone *','5550103');
  await select('May we contact this person in an emergency? *','Yes');
  for(const key of ['comm_phone_calls','comm_voicemail','comm_text','comm_email','comm_portal','comm_mail']){
    await patientForm.locator('select[name="'+key+'"]').selectOption(key==='comm_portal'?'Yes':'No');
  }
  for(const checkbox of await patientForm.getByRole('checkbox',{name:/^Not applicable —/}).all())await checkbox.check();
  await saveAndReopen(2,{emergency_contact_name:'Fictional Browser Contact',comm_portal:'Yes',comm_email:'No'});
  assert.equal(await patientForm.getByLabel('Emergency contact name *',{exact:true}).inputValue(),'Fictional Browser Contact');
  await tab(3).click();
  await select('How will you pay for care? *','self-pay');
  await fill('Other insurance, coordination-of-benefits, or billing information','FICTIONAL-BROWSER-INSURANCE');
  await saveAndReopen(3,{insurance_coverage:'self-pay',insurance_notes:'FICTIONAL-BROWSER-INSURANCE'});
  assert.equal(await selectField('How will you pay for care? *').inputValue(),'self-pay');
  await tab(4).click();
  await fill('What brings you to counseling now? *','Fictional browser concern');
  await fill('What would you like to achieve through counseling? *','Fictional browser goal');
  await select('Overall, how much do these concerns interfere with daily life? *','Moderately');
  await pickRemaining();
  await saveAndReopen(4,{counseling_reason:'Fictional browser concern',counseling_goals:'Fictional browser goal',functional_impact:'Moderately'});
  const reopenedNarrative=label=>patientForm.locator('.intakeNarrative label').filter({hasText:label}).locator('textarea');
  assert.equal(await tab(4).getAttribute('aria-selected'),'true');
  assert.equal(await reopenedNarrative('What brings you to counseling now? *').inputValue(),'Fictional browser concern');
  assert.equal(await reopenedNarrative('What would you like to achieve through counseling? *').inputValue(),'Fictional browser goal');
  console.log('Patient browser page 4 narrative values reopened.');
  await tab(5).click();
  await patientForm.getByRole('checkbox',{name:'I have no treatment entries to report',exact:true}).check();
  await select('Have you received counseling, psychotherapy, psychiatric care, or psychological services before? *','No');
  for(const checkbox of await patientForm.getByRole('checkbox',{name:/^Not applicable —/}).all())await checkbox.check();
  await saveAndReopen(5,{treatment_history_entries:'[]',prior_mental_health_treatment:'No',prior_therapists:'Not applicable'});
  assert.ok(await patientForm.getByRole('checkbox',{name:'I have no treatment entries to report',exact:true}).isChecked());
  await tab(6).click();
  const patientMedicationLookup=patientForm.getByRole('button',{name:'Search medication catalog',exact:true});
  const patientMedication=patientForm.getByLabel('Medication',{exact:true});
  const patientMedicationAmount=patientForm.getByLabel('Amount taken each time',{exact:true});
  assert.equal(await patientMedicationLookup.getAttribute('aria-expanded'),'false');
  await patientMedicationLookup.click();
  await patientForm.getByText('Enter at least two letters of a brand or generic name to search.',{exact:true}).waitFor();
  assert.equal(await patientMedicationLookup.getAttribute('aria-expanded'),'true');
  await patientMedicationLookup.click();
  assert.equal(await patientMedicationLookup.getAttribute('aria-expanded'),'false');
  await patientMedicationAmount.fill('Fictional amount');
  await patientMedication.fill('Zoloft');
  await patientForm.getByRole('button',{name:'sertraline 100 MG Oral Tablet [Zoloft]',exact:true}).waitFor();
  await patientForm.getByRole('button',{name:'sertraline 50 MG Oral Tablet [Zoloft]',exact:true}).click();
  assert.equal(await patientMedication.inputValue(),'sertraline 50 MG Oral Tablet [Zoloft]');
  assert.equal(await patientMedicationAmount.inputValue(),'Fictional amount');
  assert.equal(await patientMedicationLookup.getAttribute('aria-expanded'),'false');
  // A populated medication must not coexist with the explicit no-medications state.
  // Clearing text alone leaves the entry's Current status intact. Use the real
  // removal control and its confirmation rather than bypassing the guard.
  const noCurrentMedications=patientForm.getByRole('checkbox',{name:'I do not currently take any medications',exact:true});
  assert.ok(await noCurrentMedications.isDisabled(),'Medication entry and explicit absence are mutually exclusive');
  const removeMedication=patientForm.getByRole('button',{name:'Remove medication 1',exact:true});
  const confirmRemoval=patientPage.waitForEvent('dialog').then(async dialog=>{
    const message=dialog.message();
    await dialog.accept();
    return message;
  });
  await removeMedication.click();
  assert.equal(await confirmRemoval,'Remove this medication from the draft? Save the draft to keep this change.');
  assert.ok(await noCurrentMedications.isEnabled());
  assert.ok(await noCurrentMedications.isChecked(),'Removing the final entry represents an explicit empty list');
  await noCurrentMedications.uncheck();
  await noCurrentMedications.check();
  console.log('Patient intake medication catalog: visible lookup, strengths, unchanged reported amount and explicit no-medications guard verified.');
  await select('Medication Allergy Status','Medication allergies reported');
  for(const checkbox of await patientForm.getByRole('checkbox',{name:/^Not applicable —/}).all())await checkbox.check();
  await reopenedNarrative('Medication Allergies / Reactions').fill('Fictional medication allergy boundary');
  await saveAndReopen(6,{medication_entries:'[]',medication_allergy_status:'Medication allergies reported',medication_allergy_notes:'Fictional medication allergy boundary'});
  assert.equal(await reopenedNarrative('Medication Allergies / Reactions').inputValue(),'Fictional medication allergy boundary');
  assert.ok(await patientForm.getByRole('checkbox',{name:'I do not currently take any medications',exact:true}).isChecked());
  // Keep the early submission guard, then continue through the actual
  // clinical, safety, routing and legal controls. No fixture writes.
  await tab(14).click();
  await patientPage.getByRole('button',{name:'Review and submit'}).click();
  await patientPage.getByRole('alert').filter({hasText:'Complete and save page 7 before submitting.'}).waitFor();
  assert.equal(await tab(7).getAttribute('aria-selected'),'true');
  assert.equal((await readPatient()).status,'draft');
  const {readFile}=await import('node:fs/promises');
  const medicalDefinition=JSON.parse(await readFile('lib/patient/medical-substance-definition.json','utf8'));
  const medicalExpected={definition_version:medicalDefinition.version,selections:{},notes:{}};
  for(const group of medicalDefinition.groups){
    const choice=group.key==='medical_conditions'?'High blood pressure':'None reported';
    assert.ok(group.choices.includes(choice));
    const control=patientForm.locator('input[name="medical_history_'+group.key+'"][value="'+choice+'"]');
    await control.check();
    medicalExpected.selections[group.key]=[choice];
  }
  await patientForm.getByText('Details / Dates, amounts, care contacts and other information',{exact:true}).click();
  for(const [key,label] of Object.entries(medicalDefinition.notes)){
    if(['primary_care_provider','pcp_phone'].includes(key)){medicalExpected.notes[key]='';continue;}
    if(key==='other_allergies'){
      medicalExpected.notes[key]='Fictional non-medication allergy boundary';
      await reopenedNarrative(label).fill(medicalExpected.notes[key]);
    }else{
      medicalExpected.notes[key]='Not applicable';
      await patientForm.getByRole('checkbox',{name:'Not applicable — '+label,exact:true}).check();
    }
  }
  await saveAndReopen(7,{medical_substance_history:JSON.stringify(medicalExpected)});
  assert.ok(await patientForm.locator('input[name="medical_history_medical_conditions"][value="High blood pressure"]').isChecked());
  await patientForm.getByText('Details / Dates, amounts, care contacts and other information',{exact:true}).click();
  assert.equal(await reopenedNarrative(medicalDefinition.notes.other_allergies).inputValue(),medicalExpected.notes.other_allergies);
  assert.equal((await readPatient()).answers.medication_allergy_notes,'Fictional medication allergy boundary');
  await tab(8).click();
  const riskKeys=['suicidal_thoughts_current','suicidal_plan_current','homicidal_thoughts_current','abuse_neglect_current','weapons_access'];
  for(const key of riskKeys)await patientForm.locator('input[name="'+key+'_no"]').check();
  await patientForm.getByRole('checkbox',{name:/^Not applicable — If yes to any safety question/}).check();
  await reopenedNarrative('People, responsibilities, beliefs, or supports that help keep you safe').fill('Fictional protective support');
  await saveAndReopen(8,{...Object.fromEntries(riskKeys.map(key=>[key,'No'])),violence_risk_details:'Not applicable',protective_factors:'Fictional protective support'});
  for(const key of riskKeys)assert.ok(await patientForm.locator('input[name="'+key+'_no"]').isChecked());
  assert.equal(await reopenedNarrative('People, responsibilities, beliefs, or supports that help keep you safe').inputValue(),'Fictional protective support');
  await tab(9).click();
  await reopenedNarrative('Significant trauma, abuse, loss, violence, or other adverse experiences you want your clinician to know about').fill('Fictional dedicated trauma boundary');
  await patientForm.getByRole('button',{name:'No checklist items to report',exact:true}).click();
  const traumaDefinition=JSON.parse(await readFile('lib/patient/trauma-history-definition.json','utf8'));
  const emptyTrauma={definition_version:traumaDefinition.version,selections:Object.fromEntries(traumaDefinition.groups.map(group=>[group.key,[]]))};
  const browserContextLabels={family_household:'Current household, family, and important relationships',social_supports:'Friends, family, community, faith, or other supports',education_history:'Education, learning difficulties, or school concerns',employment_history:'Employment / occupation and current work concerns',military_history:'Military service / veteran status, if applicable',cultural_spiritual_factors:'Cultural, spiritual, religious, identity, or community factors important to your care',strengths_interests:'Personal strengths, interests, and coping resources'};
  const browserClinicalContext=Object.fromEntries(Object.keys(browserContextLabels).map(key=>[key,'FICTIONAL-BROWSER-CONTEXT-'+key]));
  for(const [key,label] of Object.entries(browserContextLabels))await reopenedNarrative(label).fill(browserClinicalContext[key]);
  await saveAndReopen(9,{trauma_history:'Fictional dedicated trauma boundary',trauma_history_checklist:JSON.stringify(emptyTrauma),...browserClinicalContext});
  for(const [key,label] of Object.entries(browserContextLabels))assert.equal(await reopenedNarrative(label).inputValue(),browserClinicalContext[key]);
  assert.equal(await reopenedNarrative('Significant trauma, abuse, loss, violence, or other adverse experiences you want your clinician to know about').inputValue(),'Fictional dedicated trauma boundary');
  assert.equal(await patientForm.locator('input[name^="trauma-checklist-"]:checked').count(),0);
  await tab(10).click();
  const legalDefinition=JSON.parse(await readFile('lib/patient/legal-routing-definition.json','utf8'));
  const routingAnswers=Object.fromEntries(legalDefinition.questions.map(q=>[q.id,'No']));
  assert.ok(await savePage.isDisabled(),'Unanswered legal directory cannot be saved');
  for(const key of Object.keys(routingAnswers))await patientForm.locator('input[name="routing-'+key+'"][value="No"]').check();
  await saveAndReopen(10,{legal_routing_answers:JSON.stringify({version:legalDefinition.version,answers:routingAnswers})});
  for(const key of Object.keys(routingAnswers))assert.ok(await patientForm.locator('input[name="routing-'+key+'"][value="No"]').isChecked());
  for(let number=15;number<=21;number++)assert.equal(await tab(number).getAttribute('data-page-status'),'optional');
  await tab(14).click();
  await patientPage.getByRole('button',{name:'Review and submit'}).click();
  await patientPage.getByRole('alert').filter({hasText:'Complete and save page 11 before submitting.'}).waitFor();
  assert.equal(await tab(11).getAttribute('aria-selected'),'true');
  const browserName='Fictional Browser Patient B';
  const markNarrativesNA=async()=>{for(const box of await patientForm.getByRole('checkbox',{name:/^Not applicable —/}).all())await box.check();};
  await select('Decision about outpatient counseling','Yes, I consent to outpatient counseling');
  await markNarrativesNA();
  await fill('Electronic signature for informed treatment consent (if Yes)',browserName);
  await fill('Date signed (if Yes)',today);
  await saveAndReopen(11,{treatment_consent:'Yes, I consent to outpatient counseling',treatment_signature:browserName,treatment_signature_date:today,treatment_questions:'Not applicable'});
  assert.equal(await patientForm.getByLabel('Electronic signature for informed treatment consent (if Yes)',{exact:true}).inputValue(),browserName);
  await tab(12).click();
  await select('Financial information review','I reviewed this information');
  await markNarrativesNA();
  await fill('Electronic signature acknowledging financial information (if reviewed)',browserName);
  await fill('Date signed (if reviewed)',today);
  await saveAndReopen(12,{financial_review:'I reviewed this information',financial_signature:browserName,financial_signature_date:today,financial_questions:'Not applicable'});
  assert.equal(await patientForm.getByLabel('Electronic signature acknowledging financial information (if reviewed)',{exact:true}).inputValue(),browserName);
  await tab(13).click();
  await select('Did you receive or review the Notice of Privacy Practices?','Decline acknowledgment');
  await markNarrativesNA();
  await saveAndReopen(13,{npp_received:'Decline acknowledgment',npp_signature:'',npp_signature_date:'',npp_questions:'Not applicable'});
  assert.equal(await selectField('Did you receive or review the Notice of Privacy Practices?').inputValue(),'Decline acknowledgment');
  await tab(14).click();
  await select('I certify that the information I provided is accurate and complete to the best of my knowledge.','Yes');
  await select('I agree that typing my name below constitutes my electronic signature for this intake questionnaire and acknowledgments.','Yes');
  await fill('Electronic signature — type your full legal name *',browserName);
  await fill('Date signed *',today);
  await saveAndReopen(14,{information_accuracy:'Yes',electronic_signature_consent:'Yes',patient_signature:browserName,patient_signature_date:today});
  assert.equal(await patientForm.getByLabel('Electronic signature — type your full legal name *',{exact:true}).inputValue(),browserName);
  // Explicit negative decisions exercise the distinct optional forms
  // without ever creating a disclosure authorization.
  const declines=[
    [15,'Telehealth preference','No, in-person care only','telehealth_choice','telehealth_signature','telehealth_signature_date'],
    [16,'Electronic documents and portal preference','I request paper intake','electronic_choice','electronic_signature','electronic_signature_date'],
    [17,'Who is signing this intake?','Patient signing for myself','representative_signer','representative_signature','representative_signature_date'],
    [18,'Do you want to authorize a disclosure to another person or organization?','No','roi_authorize','roi_signature','roi_signature_date'],
    [19,'Authorize a specific use or disclosure of Part 2 substance-use records?','No','part2_authorize','part2_signature','part2_signature_date'],
    [20,'Authorize disclosure of separate SUD counseling notes?','No','sud_notes_authorize','sud_notes_signature','sud_notes_signature_date'],
    [21,'Do you authorize disclosure of psychotherapy notes?','No','psych_notes_authorize','psych_notes_signature','psych_notes_signature_date']
  ];
  for(const [number,label,decision,key,signature,date] of declines){
    await tab(number).click();
    await select(label,decision);
    if(number<=16)await markNarrativesNA();
    await saveAndReopen(number,{[key]:decision,[signature]:'',[date]:''});
    assert.equal(await selectField(label).inputValue(),decision);
  }
  const beforeFinal=await readPatient();
  assert.equal(beforeFinal.status,'draft');
  await tab(14).click();
  await patientPage.getByRole('button',{name:'Review and submit'}).click();
  await patientPage.getByRole('button',{name:'Confirm submission',exact:true}).click();
  await patientPage.getByRole('status').filter({hasText:'Your questionnaire has been submitted to the practice.'}).waitFor();
  const afterFinal=await readPatient();
  assert.equal(afterFinal.status,'submitted');
  assert.equal(afterFinal.version,beforeFinal.version+1);
  assert.ok(Number.isFinite(Date.parse(afterFinal.submitted_at)));
  assert.deepEqual(afterFinal.answers,beforeFinal.answers);
  assert.deepEqual(afterFinal.completed_pages,beforeFinal.completed_pages);
  await patientPage.reload();
  await tabs.waitFor({state:'visible'});
  await patientPage.getByText('Signed submissions are intentionally locked',{exact:false}).waitFor();
  assert.equal(await savePage.count(),0);
  assert.equal(await patientPage.getByRole('button',{name:'Review and submit'}).count(),0);
  assert.ok(await patientForm.getByLabel('Full legal name *',{exact:true}).isDisabled());
  assert.equal(checked(await a.client.from('patient_intakes').select('patient_id').eq('patient_id',b.id),'browser submitted intake isolation').length,0);
  console.log('Patient browser pages 1–21, independent draft readback, incomplete-submission guards, final submission, exact preserved answers and locked reopen passed.');
  // Join the actual website-submitted patient B to their own central
  // chart and clinician review; patient A's earlier API fixture cannot
  // substitute for this same-source browser-to-browser acceptance.
  const bChart=checked(await admin.client.from('clinical_patients').select('id,account_id').eq('account_id',b.id).is('directory_deleted_at',null).single(),'browser patient explicit central chart');
  assert.notEqual(bChart.id,chart.id);
  const bSourceUrl=route+'?patient='+bChart.id;
  const bSourceResponse=await req(admin,bSourceUrl);
  assert.equal(bSourceResponse.status,200);
  const bSource=await bSourceResponse.json();
  assert.equal(bSource.patientId,bChart.id);
  assert.equal(bSource.source.accountId,b.id);
  assert.equal(bSource.source.status,'submitted');
  assert.equal(bSource.source.version,afterFinal.version);
  assert.equal(bSource.source.questionnairePacketVersion,'2026-11-29-directory-context-1');
  assert.equal(Date.parse(bSource.source.submittedAt),Date.parse(afterFinal.submitted_at));
  assert.equal(bSource.sections.length,21);
  assert.equal(bSource.unmappedKeys.length,0);
  assert.equal(bSource.reviews.length,0);
  const bProtected=['FICTIONAL-BROWSER-INSURANCE','Fictional medication allergy boundary','Fictional dedicated trauma boundary'];
  for(const value of bProtected)assert.ok(!JSON.stringify(bSource).includes(value),'Protected browser source crossed general BPS boundary');
  const bReviewUrl=origin+'/emr/bps-intake?patient='+bChart.id;
  assert.equal((await page.goto(bReviewUrl)).status(),200);
  await page.getByText('Sections audited: 21/21',{exact:false}).waitFor();
  await page.getByText('Fictional browser concern',{exact:true}).waitFor({state:'attached'});
  await prepare.click();
  const bObservation='Fictional independent review of actual browser-submitted patient B';
  await noteFields.first().fill(bObservation);
  await page.getByRole('checkbox',{name:/I reviewed this intake/i}).check();
  const [bSavedResponse]=await Promise.all([
    page.waitForResponse(r=>r.url()===route&&r.request().method()==='POST'),
    saveButton.click()
  ]);
  assert.equal(bSavedResponse.status(),201);
  const bSaved=await bSavedResponse.json();
  await page.getByText('snapshot saved AND independently verified',{exact:false}).waitFor();
  const bHistoryResponse=await req(admin,bSourceUrl);
  assert.equal(bHistoryResponse.status,200);
  const bHistory=await bHistoryResponse.json();
  assert.equal(bHistory.reviews.length,1);
  assert.equal(bHistory.reviews[0].id,bSaved.id);
  assert.equal(bHistory.reviews[0].source_version,afterFinal.version);
  assert.equal(bHistory.reviews[0].source_status,'submitted');
  assert.equal(bHistory.reviews[0].clinical_answers.counseling_reason,'Fictional browser concern');
  for(const [key,value] of Object.entries(browserClinicalContext))assert.equal(bHistory.reviews[0].clinical_answers[key],value,'Same patient browser context snapshot '+key);
  assert.equal(bHistory.reviews[0].clinician_notes.presenting,bObservation);
  for(const value of bProtected)assert.ok(!JSON.stringify(bHistory).includes(value),'Protected browser source crossed persisted BPS boundary');
  await page.reload();
  await page.getByText('Sections audited: 21/21',{exact:false}).waitFor();
  await page.locator('summary').filter({hasText:'Previously saved immutable clinician reviews (1)'}).click();
  await page.getByText(bObservation,{exact:true}).waitFor();
  assert.equal(await prepare.count(),0);
  assert.equal(await sourceNav.getByRole('link').count(),7);
  for(const link of await sourceNav.getByRole('link').all()){
    const href=await link.getAttribute('href');
    assert.equal(new URL(href,origin).searchParams.get('patient'),bChart.id,'Every original BPS link must target browser patient B');
  }
  assert.deepEqual((await readPatient()).answers,afterFinal.answers,'Clinician review must not change signed patient answers');
  const aHistoryResponse=await req(admin,chartUrl);
  assert.equal(aHistoryResponse.status,200);
  const aHistory=await aHistoryResponse.json();
  assert.equal(aHistory.reviews.length,1);
  assert.equal(aHistory.reviews[0].id,saved.id,'Patient A history must remain unchanged');
  assert.equal((await req(a,bSourceUrl)).status,403);
  console.log('Same-patient 21-page browser submission to linked central BPS clinician browser review, independent provenance and reopened history passed.');

  // On the SAME browser-submitted chart, explicitly place patient-attributed
  // history into actual original BPS notes, then save and independently reopen.
  // Neither viewing the source nor clicking placement may create a chart record.
  const readBrowserPatientChart=async()=>{
    const response=await fetch(workflowUrl,{method:'POST',headers:{cookie:admin.cookie(),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({path:'/api/chart?patient='+bChart.id,method:'GET',body:null,patientId:bChart.id,expectedRevision:0})});
    assert.equal(response.status,200,'Independent browser patient chart read');
    const result=await response.json();
    assert.equal(result.value.patient.id,bChart.id);
    assert.ok(Array.isArray(result.value.records));
    return result;
  };
  const contextDestinations=[
    ['family_origin','biopsychosocial_family_origin','other_notes','family-of-origin',['family_household','social_supports']],
    ['developmental_personal','biopsychosocial_developmental_personal','source_notes','developmental-history',Object.keys(browserClinicalContext)]
  ];
  for(const [subpage,action,noteKey,label,expectedKeys] of contextDestinations){
    await page.goto(bReviewUrl);
    const link=sourceNav.locator('a[href*="bps_page='+subpage+'"]');
    await link.click();
    const form=page.locator('form[data-action="'+action+'"]');
    await form.waitFor({state:'visible'});
    assert.equal(new URL(page.url()).searchParams.get('patient'),bChart.id);
    const field=form.locator('textarea[name="'+noteKey+'"]');
    await field.waitFor({state:'attached'});
    assert.equal(await field.inputValue(),'','Fictional chart starts with blank destination note');
    const before=await readBrowserPatientChart();
    const place=page.getByRole('button',{name:'Place patient-reported source references in blank '+label+' draft notes',exact:true});
    await place.click();
    await page.getByText('Patient report placed in the unsaved original '+label+' draft.',{exact:false}).waitFor();
    const attributed=await field.inputValue();
    assert.ok(attributed.startsWith('Unverified patient-reported website intake, version '+afterFinal.version+', submitted '));
    assert.ok(attributed.includes('Clinician review required.'));
    for(const [key,value] of Object.entries(browserClinicalContext)){
      assert.equal(attributed.includes(value),expectedKeys.includes(key),'Exact source routing for '+subpage+' / '+key);
      if(expectedKeys.includes(key))assert.ok(attributed.split('\n').some(line=>line.startsWith('Patient-reported ')&&line.endsWith(': '+value)),'Explicit patient attribution '+key);
    }
    for(const value of bProtected)assert.ok(!attributed.includes(value),'Protected source must not enter original notes');
    assert.deepEqual(await readBrowserPatientChart(),before,'Explicit placement must not persist a chart mutation');
    // A separate clinician action, not source placement, saves the unsigned form.
    const [savedForm]=await Promise.all([
      page.waitForResponse(r=>{
        if(r.url()!==workflowUrl||r.request().method()!=='POST')return false;
        try{const p=r.request().postDataJSON();return p.path==='/api/save'&&p.body?.action===action;}catch{return false;}
      }),
      form.locator('button[type="submit"]').click()
    ]);
    assert.equal(savedForm.status(),200);
    const receipt=await savedForm.json();
    assert.equal(receipt.revision,before.revision+1);
    await page.locator('#status').filter({hasText:'Saved '+action+' to the central patient record. The immutable snapshot is available in record history.'}).waitFor();
    const after=await readBrowserPatientChart();
    assert.equal(after.revision,receipt.revision);
    const previousIds=new Set(before.value.records.map(r=>r.id));
    const added=after.value.records.filter(r=>!previousIds.has(r.id));
    assert.equal(added.length,1);
    assert.equal(added[0].kind,action);
    assert.equal(added[0].notes[noteKey],attributed,'Exact attributed source notes persisted in original form');
    for(const old of before.value.records)assert.deepEqual(after.value.records.find(r=>r.id===old.id),old,'Earlier chart records remain immutable');
    await page.reload();
    await form.waitFor({state:'visible'});
    assert.equal(new URL(page.url()).searchParams.get('patient'),bChart.id);
    assert.equal(await field.inputValue(),attributed,'Original source note survives independent reload');
    await place.click();
    await page.getByText('Existing clinician draft notes were preserved.',{exact:false}).waitFor();
    assert.equal(await field.inputValue(),attributed,'Existing persisted note is not overwritten by repeated placement');
    assert.deepEqual(await readBrowserPatientChart(),after,'Repeated placement must not change chart');
    console.log('Same-patient explicit original BPS source placement, separate save, independent record readback and reopen passed: '+subpage);
  }
  assert.deepEqual((await readPatient()).answers,afterFinal.answers,'Original BPS form saves must not alter signed intake');


  // Fresh browser context: do not inject a preverified admin session.
  // Complete password login and the real existing local TOTP factor
  // through the website before using the appointment interface.
  const scheduleContext=await browserContext({browserCookies:()=>[]});
  const schedulePage=await scheduleContext.newPage();
  schedulePage.setDefaultTimeout(30000);
  await schedulePage.goto(origin+'/appointments');
  await schedulePage.waitForURL(u=>u.pathname==='/login');
  await schedulePage.goto(origin+'/login?next=%2Fappointments');
  await schedulePage.getByLabel('Email',{exact:true}).fill('emr-local-clinician@example.com');
  await schedulePage.getByLabel('Password',{exact:true}).fill(password);
  await schedulePage.getByRole('button',{name:'Sign in',exact:true}).click();
  await schedulePage.waitForURL(u=>u.pathname==='/account/security');
  assert.equal(await schedulePage.getByRole('heading',{name:'Appointment administration'}).count(),0);
  assert.equal((await schedulePage.request.get(chartUrl)).status(),403,'Browser AAL1 must not access protected clinical endpoint');
  await schedulePage.getByRole('button',{name:'Verify with Local fictional TOTP'}).click();
  await schedulePage.getByLabel('Six-digit authenticator code').fill(totp(factor.totp.secret));
  await schedulePage.getByRole('button',{name:'Verify and continue'}).click();
  await schedulePage.waitForURL(u=>u.pathname==='/appointments');
  await schedulePage.getByRole('heading',{name:'Appointment administration'}).waitFor();
  assert.equal((await schedulePage.request.get(chartUrl)).status(),200,'Browser verified AAL2 must reach protected clinical endpoint');
  console.log('Actual browser administrator password login, AAL1 denial, TOTP verification and authorized scheduler entry passed.');

  // Fixture only: office hours/settings on the disposable loopback
  // database. All bookings, recurrence edits and cancellations below
  // must be made by the real browser controls, not fixture SQL.
  checked(await admin.client.from('appointment_settings').update({scheduling_enabled:true,timezone:'UTC',minimum_notice_hours:0,maximum_advance_days:60,appointment_duration_minutes:50}).eq('id',true).select().single(),'isolated scheduler settings');
  const dayOffset=3;
  const first=new Date(Date.now()+dayOffset*86400000);
  const dates=[0,7,14].map(n=>new Date(first.getTime()+n*86400000).toISOString().slice(0,10));
  checked(await admin.client.from('appointment_availability_rules').insert({weekday:first.getUTCDay(),start_time:'08:00',end_time:'18:00'}).select().single(),'isolated office hours');
  await schedulePage.reload();
  const calendarMenu=schedulePage.getByRole('navigation',{name:'Calendar menu'});
  await calendarMenu.getByRole('button',{name:'Place patient appointments',exact:true}).click();
  const bookingForm=schedulePage.locator('form.appointmentSettingsForm');
  await bookingForm.locator('select').first().locator('option[value="'+b.id+'"]').waitFor({state:'attached'});
  const patientSelect=bookingForm.locator('select').filter({has:schedulePage.locator('option[value="'+b.id+'"]')});
  assert.equal(await patientSelect.count(),1,'Exactly one booking control offers the linked fictional patient');
  await patientSelect.selectOption(b.id);
  assert.equal(await patientSelect.inputValue(),b.id);
  await bookingForm.getByLabel('First appointment date').fill(dates[0]);
  await bookingForm.getByLabel('Appointment start').fill('10:00');
  const repeatSelect=bookingForm.locator('select').filter({has:schedulePage.getByRole('option',{name:'Every week',exact:true})});
  assert.equal(await repeatSelect.count(),1,'Exactly one weekly recurrence control');
  await repeatSelect.selectOption('1');
  assert.equal(await repeatSelect.inputValue(),'1');
  await bookingForm.getByLabel('Repeat through (up to one year)').fill(dates[2]);
  await bookingForm.getByRole('button',{name:'Book patient appointments'}).click();
  await schedulePage.getByRole('status').filter({hasText:'3 appointments booked.'}).waitFor();
  const readBookings=async()=>checked(await admin.client.from('appointments').select('id,patient_id,patient_name,series_id,starts_at,ends_at,status').eq('patient_id',b.id).order('starts_at'),'independent appointment readback');
  const booked=await readBookings();
  assert.equal(booked.length,3);
  assert.ok(booked[0].series_id);
  for(let i=0;i<3;i++){
    assert.equal(booked[i].series_id,booked[0].series_id);
    assert.equal(booked[i].patient_id,b.id);
    assert.equal(booked[i].status,'booked');
    assert.equal(new Date(booked[i].starts_at).toISOString(),dates[i]+'T10:00:00.000Z');
    assert.equal(Date.parse(booked[i].ends_at)-Date.parse(booked[i].starts_at),50*60000);
  }
  assert.equal(checked(await a.client.from('appointments').select('id').eq('patient_id',b.id),'other patient appointment isolation').length,0);
  assert.equal(checked(await b.client.from('appointments').select('id').eq('patient_id',b.id),'own patient appointments').length,3);
  await calendarMenu.getByRole('button',{name:'Booked appointments',exact:true}).click();
  const calendar=schedulePage.getByRole('table',{name:'Monthly appointment calendar'});
  await calendar.waitFor({state:'visible'});
  const goMonth=async date=>{
    const label=new Date(date+'T12:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
    const heading=schedulePage.locator('.calendarToolbar h2');
    if((await heading.textContent())!==label)await schedulePage.getByRole('button',{name:'Next month'}).click();
    await schedulePage.getByRole('heading',{name:label,exact:true}).waitFor();
  };
  const event=(date,time)=>calendar.getByRole('button',{name:new RegExp(', '+date+', '+time+'$')});
  await goMonth(dates[0]);
  await event(dates[0],'10:00').click();
  const scopeSelect=schedulePage.locator('.calendarEditor select').filter({has:schedulePage.getByRole('option',{name:'This and future appointments in this series',exact:true})});
  await scopeSelect.selectOption('future');
  assert.equal(await scopeSelect.inputValue(),'future');
  await schedulePage.getByLabel('Start time').fill('11:00');
  await schedulePage.getByRole('button',{name:'Save changes',exact:true}).click();
  await schedulePage.getByText('3 appointments updated.',{exact:false}).waitFor();
  // The inherited edit RPC atomically cancels and replaces rows,
  // preserving the original historical IDs rather than editing them.
  const afterShift=await readBookings();
  assert.equal(afterShift.length,6,'Exactly three original and three replacement rows must remain');
  const originalIds=new Set(booked.map(x=>x.id));
  const originals=afterShift.filter(x=>originalIds.has(x.id));
  assert.deepEqual(originals,booked.map(x=>({...x,status:'cancelled'})),'Original booking history must be unchanged except cancellation status');
  const shifted=afterShift.filter(x=>!originalIds.has(x.id));
  assert.equal(shifted.length,3);
  assert.equal(new Set(shifted.map(x=>x.id)).size,3);
  for(let i=0;i<3;i++){
    assert.equal(shifted[i].series_id,booked[i].series_id);
    assert.equal(shifted[i].patient_id,b.id);
    assert.equal(shifted[i].patient_name,booked[i].patient_name);
    assert.equal(shifted[i].status,'booked');
    assert.equal(new Date(shifted[i].starts_at).toISOString(),dates[i]+'T11:00:00.000Z');
    assert.equal(Date.parse(shifted[i].ends_at)-Date.parse(shifted[i].starts_at),50*60000);
  }
  assert.equal(checked(await a.client.from('appointments').select('id').eq('patient_id',b.id),'other patient replacement isolation').length,0);
  await event(dates[0],'11:00').click();
  await scopeSelect.selectOption('one');
  assert.equal(await scopeSelect.inputValue(),'one');
  await schedulePage.getByRole('button',{name:'Cancel appointment',exact:true}).click();
  await schedulePage.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
  await schedulePage.getByText('1 appointment cancelled.',{exact:false}).waitFor();
  const cancelled=await readBookings();
  assert.equal(cancelled.length,6,'Cancellation must preserve original and replacement history');
  assert.deepEqual(cancelled,afterShift.map(x=>x.id===shifted[0].id?{...x,status:'cancelled'}:x),'Only selected replacement may change; original history and remaining active series must be preserved');
  assert.equal(cancelled.filter(x=>x.status==='booked').length,2);
  assert.equal(checked(await a.client.from('appointments').select('id').eq('patient_id',b.id),'other patient cancelled series isolation').length,0);
  await schedulePage.reload();
  await calendar.waitFor({state:'visible'});
  await goMonth(dates[0]);
  await schedulePage.locator('table[aria-label="Monthly appointment calendar"][aria-busy="false"]').waitFor();
  assert.equal(await event(dates[0],'11:00').count(),0,'Cancelled event must disappear from reopened calendar');
  await goMonth(dates[1]);
  await event(dates[1],'11:00').waitFor();
  console.log('Actual browser recurring bookings, independent row and series readback, future edits, single cancellation, reopened calendar and patient isolation passed.');
  // Exercise the actual chart-bound CSEQ assignment and recipient
  // workflow. Only the provider receipt is a synthetic local fixture;
  // no email is sent, and no hosted credentials or systems are used.
  const assignmentApi=origin+'/api/admin/test-assignments';
  const recipientApi=origin+'/api/assigned-tests/connected';
  const createdResponse=await schedulePage.request.post(assignmentApi,{headers:{Origin:origin},data:{action:'create',firstName:'Fictional',lastName:'CSEQ Recipient',email:'emr-local-patient-b@example.com',testKey:'cseq',patientId:bChart.id}});
  assert.equal(createdResponse.status(),201,'Actual authenticated administrator assignment creation');
  const assignmentReceipt=await createdResponse.json();
  assert.equal(assignmentReceipt.created,true);assert.equal(assignmentReceipt.emailed,false);
  const assignmentId=assignmentReceipt.id;assert.match(assignmentId,/^[a-f0-9-]{36}$/);
  const readAssignment=async()=>checked(await admin.client.from('psych_test_assignments').select('id,assigned_by,patient_id,recipient_email,test_key,status,connected_source,connected_source_hash,sent_at,expires_at').eq('id',assignmentId).single(),'independent connected assignment readback');
  const assignmentDraft=await readAssignment();
  assert.equal(assignmentDraft.assigned_by,admin.id);assert.equal(assignmentDraft.patient_id,bChart.id);
  assert.equal(assignmentDraft.recipient_email,'emr-local-patient-b@example.com');
  assert.equal(assignmentDraft.test_key,'cseq');assert.equal(assignmentDraft.status,'draft');
  assert.equal(assignmentDraft.sent_at,null);assert.match(assignmentDraft.connected_source_hash,/^[a-f0-9]{64}$/);
  const definition=assignmentDraft.connected_source;
  assert.equal(definition.testKey,'cseq');assert.ok(definition.items.length>7);
  const recipientUrl=recipientApi+'?id='+assignmentId;
  assert.equal((await req(b,recipientUrl)).status,403,'Draft must be inaccessible before provider acceptance');
  checked(await admin.client.from('psych_test_assignments').update({status:'sent',sent_at:new Date().toISOString(),email_provider_id:'local-synthetic-cseq-provider-receipt'}).eq('id',assignmentId).select('id').single(),'synthetic local provider acceptance fixture (no email)');
  const accepted=await readAssignment();
  assert.equal(accepted.status,'sent');assert.equal(Date.parse(accepted.expires_at)-Date.parse(accepted.sent_at),14*86400000);
  assert.equal(accepted.connected_source_hash,assignmentDraft.connected_source_hash);
  assert.equal((await req(a,recipientUrl)).status,403,'Wrong verified patient must not load invitation');
  const recipientContext=await browserContext({browserCookies:()=>[]});
  const recipientPage=await recipientContext.newPage();recipientPage.setDefaultTimeout(30000);
  const invitationPath='/patient/assigned-tests/'+assignmentId;
  await recipientPage.goto(origin+invitationPath);
  await recipientPage.waitForURL(u=>u.pathname==='/login');
  await recipientPage.getByLabel('Email',{exact:true}).fill('emr-local-patient-b@example.com');
  await recipientPage.getByLabel('Password',{exact:true}).fill(password);
  await recipientPage.getByRole('button',{name:'Sign in',exact:true}).click();
  await recipientPage.waitForURL(u=>u.pathname===invitationPath);
  await recipientPage.getByRole('heading',{name:definition.title,exact:true}).waitFor();
  const start=recipientPage.getByRole('button',{name:'Start questionnaire',exact:true});
  assert.ok(await start.isDisabled(),'Explicit recipient identity confirmation required');
  await recipientPage.getByRole('checkbox').check();await start.click();
  const readResponse=async()=>checked(await admin.client.from('connected_assignment_responses').select('assignment_id,respondent_id,answers,page,revision,status,identity_confirmed,answered_count,submitted_at').eq('assignment_id',assignmentId).maybeSingle(),'independent connected response readback');
  const reportPath='/admin/assign-test/connected-responses/'+assignmentId;
  const reportPage=await scheduleContext.newPage();reportPage.setDefaultTimeout(30000);
  await reportPage.goto(origin+reportPath);
  await reportPage.getByText('no clinical scores are calculated from partial responses',{exact:false}).waitFor();
  assert.equal(await reportPage.locator('.connectedReport').count(),0);
  const expectedAnswers={};
  const pageCount=Math.ceil(definition.items.length/7);
  for(let n=0;n<pageCount;n++){
    const items=definition.items.slice(n*7,n*7+7);
    const groups=recipientPage.locator('.asqQuestion');
    assert.equal(await groups.count(),items.length);
    const final=n===pageCount-1;
    const advance=recipientPage.getByRole('button',{name:final?'Save and submit questionnaire':'Save and next',exact:true});
    if(n===0){
      await advance.click();
      await recipientPage.getByRole('alert').filter({hasText:'Answer each question on this page'}).waitFor();
      assert.equal(await readResponse(),null,'Incomplete first page must not create a response');
    }
    for(let i=0;i<items.length;i++){
      const item=items[i],choice=(n+i)%item.options.length;
      await groups.nth(i).getByRole('radio').nth(choice).check();
      expectedAnswers[item.id]=item.options[choice].value;
    }
    await advance.click();
    if(final)await recipientPage.getByRole('heading',{name:'Questionnaire submitted',exact:true}).waitFor();
    else await recipientPage.getByRole('status').filter({hasText:'Your answers and place are saved.'}).waitFor();
    const record=await readResponse();
    assert.equal(record.assignment_id,assignmentId);assert.equal(record.respondent_id,b.id);
    assert.deepEqual(record.answers,expectedAnswers);assert.equal(record.revision,n+1);
    assert.equal(record.page,final?n:n+1);assert.equal(record.status,final?'submitted':'draft');
    assert.equal(record.identity_confirmed,true);assert.equal(record.answered_count,Object.keys(expectedAnswers).length);
    if(final)assert.ok(Number.isFinite(Date.parse(record.submitted_at)));else assert.equal(record.submitted_at,null);
    if(n===0&&!final){
      await recipientPage.reload();
      await recipientPage.getByRole('button',{name:'Resume questionnaire',exact:true}).waitFor();
      assert.ok(await recipientPage.getByRole('checkbox').isChecked());
      await recipientPage.getByRole('button',{name:'Resume questionnaire',exact:true}).click();
      await recipientPage.getByRole('heading',{name:/Questions 8–/}).waitFor();
      await reportPage.reload();
      await reportPage.getByText('no clinical scores are calculated from partial responses',{exact:false}).waitFor();
      assert.equal(await reportPage.locator('.connectedReport').count(),0);
    }
  }
  const finalResponse=await readResponse();
  assert.equal(finalResponse.answered_count,definition.items.length);
  await recipientPage.reload();
  await recipientPage.getByRole('heading',{name:'Questionnaire submitted',exact:true}).waitFor();
  assert.equal(await recipientPage.getByRole('button',{name:'Save and submit questionnaire'}).count(),0);
  const staleWrite=await recipientPage.request.post(recipientApi,{headers:{Origin:origin},data:{id:assignmentId,expectedRevision:finalResponse.revision,page:finalResponse.page,submit:true,identityConfirmed:true,answers:expectedAnswers}});
  assert.ok(staleWrite.status()>=400,'Submitted response must reject another save');
  assert.deepEqual(await readResponse(),finalResponse,'Submitted answers must remain unchanged');
  assert.equal(checked(await a.client.from('connected_assignment_responses').select('assignment_id').eq('assignment_id',assignmentId),'wrong patient response isolation').length,0);
  await reportPage.reload();
  const report=reportPage.locator('.connectedReport');
  await report.getByRole('heading',{name:/Clinical Results/}).waitFor();
  assert.equal(await report.locator('.reportAppendix .reportResponse').count(),definition.items.length);
  assert.ok(await report.locator('.reportScores meter').count()>0,'Clinician report must calculate scale results');
  await report.getByText(assignmentDraft.connected_source_hash,{exact:true}).waitFor();
  await report.getByText(assignmentId,{exact:true}).waitFor();
  await report.getByText(bChart.id,{exact:true}).waitFor();
  await report.getByText(definition.items.length+' / '+definition.items.length+' answers · revision '+finalResponse.revision,{exact:true}).waitFor();
  for(let i=0;i<definition.items.length;i++){
    const item=definition.items[i],label=item.options.find(o=>o.value===expectedAnswers[item.id]).label;
    assert.ok((await report.locator('.reportAppendix .reportResponse').nth(i).locator('p').innerText()).startsWith(label+' '),'Report appendix must match persisted response');
  }
  assert.equal(new URL(await reportPage.getByRole('link',{name:'Central patient record'}).getAttribute('href'),origin).searchParams.get('patient'),bChart.id);
  const unauthorizedReport=await recipientPage.goto(origin+reportPath);
  assert.equal(await recipientPage.locator('.connectedReport').count(),0,'Patient must not render clinician report');
  assert.notEqual(recipientPage.url(),origin+reportPath);
  await recipientContext.close();
  console.log('Local CSEQ actual assignment API, fictional provider receipt only (no email), browser recipient password login and all answers, immutable submission, independent chart-bound report rendering and patient denial passed.');
  await scheduleContext.close();
  await otherContext.close();
  await clinicianContext.close();
  console.log('Chromium local acceptance: clinician save/reload, seven original forms saved and reopened for the same chart, protected source boundaries and patient denial passed. Hosted browser and real provider delivery remain outside this local test.');

}finally{try{if(browser)await browser.close();}finally{app.kill('SIGTERM');engine.kill('SIGTERM');}}

import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
const mock=vi.hoisted(()=>({insert:vi.fn(),save:vi.fn(),list:vi.fn(),assurance:vi.fn()}));
vi.mock('@/lib/supabase/client',()=>({createClient:()=>({auth:{mfa:{listFactors:mock.list,getAuthenticatorAssuranceLevel:mock.assurance}},from:()=>{const q:any={};for(const k of ['select','eq','abortSignal','update'])q[k]=()=>q;q.insert=(p:any)=>{mock.insert(p);return q;};q.single=mock.save;return q;}})}));
import IntakeForm from '../app/patient/intake/IntakeForm';
import SecurityClient from '../app/account/security/SecurityClient';
import {validateIntake,IntakeAnswers,intakeSections,intakeSectionsForVersion,clinicalContextIntakePacketVersion,clinicalContextIntakeKeys,clinicalContextIntakeFields,clinicalContextIntakeSections} from '../lib/patient/intake';
import {narrativeMayBeSkipped,intakePageKeys,intakePageReady} from '../lib/patient/intake-progress';
import {parseTraumaHistory} from '../lib/patient/trauma-history';
import {LEGAL_PACKET_VERSION,documentsForVersion,formsForVersion,fieldsForVersion,isDirectoryLegalPacketVersion} from '../lib/patient/legal-documents';
import {safeNext} from '../lib/patient/redirect';
const complete:IntakeAnswers={legal_routing_answers:JSON.stringify({version:'1.0.0',answers:{telehealth:'No',electronic:'No',minor:'No',representative:'No',release:'No',part2:'No',sud_notes:'No',psychotherapy_notes:'No'}}),full_name:'Test Person',date_of_birth:'1990-01-01',address:'1 Example St',city:'Example',state:'KS',postal_code:'66000',phone:'5550100',email:'test@example.com',insurance_coverage:'self-pay',counseling_reason:'Test concern',
 emergency_contact_name:'Synthetic Contact',emergency_contact_relationship:'Friend',emergency_contact_phone:'5550101',emergency_contact_permission:'Yes',
 functional_impact:'Synthetic fixture only',counseling_goals:'Synthetic fixture only',prior_mental_health_treatment:'No',medical_conditions:'None',medications_current:'None',
 suicidal_thoughts_current:'No',suicidal_plan_current:'No',homicidal_thoughts_current:'No',abuse_neglect_current:'No',
 comm_phone_calls:'No',comm_voicemail:'No',comm_text:'No',comm_email:'No',comm_portal:'Yes',comm_mail:'No',
 treatment_consent:'Yes, I consent to outpatient counseling',treatment_signature:'Test Person',treatment_signature_date:'2026-10-11',
 financial_review:'I reviewed this information',financial_signature:'Test Person',financial_signature_date:'2026-10-11',
 telehealth_choice:'No, in-person care only',electronic_choice:'I agree to electronic intake and portal use',electronic_signature:'Test Person',electronic_signature_date:'2026-10-11',
 representative_signer:'Patient signing for myself',
 npp_received:'Yes',npp_signature:'Test Person',npp_signature_date:'2026-01-01',roi_authorize:'No',psych_notes_authorize:'No',part2_authorize:'No',sud_notes_authorize:'No',
 information_accuracy:'Yes',electronic_signature_consent:'Yes',patient_signature:'Test Person',patient_signature_date:'2026-01-01'};
beforeEach(()=>{vi.clearAllMocks();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});});afterEach(()=>{cleanup();vi.restoreAllMocks();});
test('incomplete drafts allowed, submission requires demographics and reason',()=>{expect(validateIntake({},false)).toBeNull();expect(validateIntake({},true)).toContain('Full legal name');expect(validateIntake(complete,true)).toBeNull();});
test('required clinical narratives cannot be skipped using Not applicable, including direct submission validation',()=>{
 expect(narrativeMayBeSkipped('counseling_reason',complete)).toBe(false);
 expect(narrativeMayBeSkipped('counseling_goals',complete)).toBe(false);
 expect(narrativeMayBeSkipped('prior_therapists',complete)).toBe(true);
 expect(validateIntake({...complete,counseling_reason:'Not applicable'},true)).toContain('What brings you to counseling');
 expect(validateIntake({...complete,counseling_goals:' Not applicable '},true)).toContain('What would you like to achieve');
 expect(validateIntake({...complete,counseling_reason:'Fictional reason',counseling_goals:'Fictional goal'},true)).toBeNull();
});
test('all positive safety flags require actual details rather than a Not applicable marker',()=>{
 for(const key of ['suicidal_thoughts_current','suicidal_plan_current','homicidal_thoughts_current','abuse_neglect_current','weapons_access']){
  const patient={...complete,[key]:'Yes',violence_risk_details:'Not applicable'};
  expect(narrativeMayBeSkipped('violence_risk_details',patient)).toBe(false);
  expect(validateIntake(patient,true)).toContain('current safety concern');
  expect(validateIntake({...patient,violence_risk_details:'Fictional clinician-directed safety details'},true)).toBeNull();
 }
 expect(narrativeMayBeSkipped('violence_risk_details',complete)).toBe(true);
});
test('unknown benefit amounts allowed; invalid percentages blocked',()=>{expect(validateIntake({...complete,coinsurance:'I don’t know'},true)).toBeNull();expect(validateIntake({...complete,coinsurance:'101'},true)).toContain('Coinsurance');expect(validateIntake({...complete,deductible:'-1'},true)).toContain('non-negative');});
test('external and script redirects rejected',()=>{for(const url of ['//evil.test','javascript:alert(1)','/\\evil.test','/\nevil'])expect(safeNext(url)).toBe('/account');expect(safeNext('/patient/intake')).toBe('/patient/intake');});
test('unfinished required pages block submission and redirect to the first incomplete page',()=>{
 render(<IntakeForm userId="patient" initial={null} defaults={complete}/>);
 fireEvent.click(screen.getByRole('tab',{name:'14'}));
 fireEvent.click(screen.getByRole('button',{name:'Review and submit'}));
 expect(screen.getByRole('alert').textContent).toContain('Complete and save page 1');
 expect(mock.insert).not.toHaveBeenCalled();
});
test('an incomplete page cannot be saved',()=>{
 render(<IntakeForm userId="patient" initial={null} defaults={{}}/>);
 expect(screen.getByRole('button',{name:'Save page'})).toHaveProperty('disabled',true);
 expect(mock.insert).not.toHaveBeenCalled();
});
test('security load failure never offers fresh factor enrollment',async()=>{
 mock.list.mockResolvedValue({error:{message:'offline'}});mock.assurance.mockResolvedValue({error:{message:'offline'}});render(<SecurityClient next="/patient/intake"/>);await screen.findByRole('alert');expect(screen.queryByRole('button',{name:'Set up authenticator-app MFA'})).toBeNull();
});
test('existing factor requires verification before adding another',async()=>{
 mock.list.mockResolvedValue({data:{totp:[{id:'factor',factor_type:'totp',status:'verified'}]},error:null});mock.assurance.mockResolvedValue({data:{currentLevel:'aal1'},error:null});render(<SecurityClient next="/patient/intake"/>);await screen.findByRole('button',{name:'Verify with authenticator app'});expect(screen.queryByRole('button',{name:'Set up authenticator-app MFA'})).toBeNull();
});


test('optional releases and telehealth are independent; acknowledgment may be declined',()=>{
 const choices={...complete,npp_received:'Decline acknowledgment',npp_signature:'',npp_signature_date:'',roi_authorize:'No',psych_notes_authorize:'No',telehealth_choice:'No, in-person care only'};
 expect(validateIntake(choices,true)).toBeNull();
 expect(validateIntake({...choices,treatment_signature:''},true)).toContain('informed treatment consent');
 expect(validateIntake({...choices,roi_authorize:'Yes'},true)).toContain('authorized discloser');
 expect(validateIntake({...choices,part2_authorize:'Yes'},true)).toContain('Part 2 discloser');
 expect(validateIntake({...choices,sud_notes_authorize:'Yes'},true)).toContain('SUD counseling-notes discloser');
 expect(validateIntake({...choices,telehealth_choice:'Yes, I consent to telehealth'},true)).toContain('telehealth');
 expect(validateIntake({...choices,representative_signer:'Parent/guardian/authorized representative'},true)).toContain('representative');
});

test('patient can continue without enrolling MFA',async()=>{
 mock.list.mockResolvedValue({data:{totp:[]},error:null});mock.assurance.mockResolvedValue({data:{currentLevel:'aal1',nextLevel:'aal1'},error:null});
 render(<SecurityClient next="/appointments" optionalMfa/>);
 expect((await screen.findByRole('link',{name:'Continue without setting up MFA'})).getAttribute('href')).toBe('/appointments');
 expect(screen.getByRole('button',{name:'Set up authenticator-app MFA'})).toBeTruthy();
});
test.each([false,true])('enrolled MFA cannot be skipped, optionalMfa=%s',async(optionalMfa)=>{
 mock.list.mockResolvedValue({data:{totp:[{id:'factor',status:'verified'}]},error:null});mock.assurance.mockResolvedValue({data:{currentLevel:'aal1',nextLevel:'aal2'},error:null});
 render(<SecurityClient next="/appointments" optionalMfa={optionalMfa}/>);
 await screen.findByRole('button',{name:'Verify with authenticator app'});expect(screen.queryByRole('link',{name:'Continue without setting up MFA'})).toBeNull();
});
test('administrator without MFA cannot skip enrollment',async()=>{
 mock.list.mockResolvedValue({data:{totp:[]},error:null});mock.assurance.mockResolvedValue({data:{currentLevel:'aal1',nextLevel:'aal1'},error:null});
 render(<SecurityClient next="/account"/>);await screen.findByRole('button',{name:'Set up authenticator-app MFA'});
 expect(screen.queryByRole('link',{name:'Continue without setting up MFA'})).toBeNull();
});

test('staged clinical-context packet preserves all released section identities and adds only seven optional clinical narratives',()=>{
 const released=intakeSectionsForVersion('2026-11-02-directory-1');
 expect(released).toBe(intakeSections);
 expect(clinicalContextIntakePacketVersion).not.toBe('2026-11-02-directory-1');
 expect(clinicalContextIntakeSections.map(s=>s.title)).toEqual(released.map(s=>s.title));
 expect(clinicalContextIntakeSections).toHaveLength(21);
 const contextIndex=released.findIndex(s=>s.title==='Trauma, family, social, educational, and occupational history');
 expect(contextIndex).toBe(8);
 for(let index=0;index<released.length;index++){
  const oldFields=released[index].fields;
  const nextFields=clinicalContextIntakeSections[index].fields;
  expect(nextFields.slice(0,oldFields.length)).toEqual(oldFields);
  expect(nextFields.slice(oldFields.length)).toEqual(index===contextIndex?clinicalContextIntakeFields:[]);
 }
 expect(clinicalContextIntakeFields.map(f=>f[0])).toEqual([...clinicalContextIntakeKeys]);
 expect(clinicalContextIntakeFields.every(f=>f[2]==='textarea'&&!f[3])).toBe(true);
 const keys=clinicalContextIntakeSections.flatMap(s=>s.fields.map(f=>f[0]));
 expect(new Set(keys).size).toBe(keys.length);
 expect(clinicalContextIntakeFields.some(f=>f[0]==='legal_history')).toBe(false);
 expect(released[contextIndex].fields.some(f=>f[0]==='family_household')).toBe(false);
});


test('staged context page uses the seven restored keys without requiring disclosure or changing released page readiness',()=>{
 const answers={trauma_history:'Not applicable',trauma_history_checklist:JSON.stringify(parseTraumaHistory(''))};
 const released=intakePageKeys(9);
 expect(intakePageKeys(9,clinicalContextIntakeSections)).toEqual([...released,...clinicalContextIntakeKeys]);
 expect(intakePageReady(9,answers)).toBe(true);
 expect(intakePageReady(9,answers,clinicalContextIntakeSections)).toBe(true);
 expect(intakePageReady(9,{...answers,trauma_history_checklist:''},clinicalContextIntakeSections)).toBe(false);
 for(const key of clinicalContextIntakeKeys){
  const reported={...answers,[key]:'Fictional patient report'};
  expect(intakePageReady(9,reported,clinicalContextIntakeSections)).toBe(true);
  expect(intakePageReady(9,{...answers,[key]:'x'.repeat(8001)},clinicalContextIntakeSections)).toBe(false);
 }
});
test('staged context validation bounds each new narrative while preserving the legal directory submission rules',()=>{
 const answers={...complete,legal_packet_version:LEGAL_PACKET_VERSION};
 expect(validateIntake(answers,true,clinicalContextIntakeSections)).toBeNull();
 for(const [key,label] of clinicalContextIntakeFields){
  expect(validateIntake({...answers,[key]:'x'.repeat(8000)},false,clinicalContextIntakeSections)).toBeNull();
  expect(validateIntake({...answers,[key]:'x'.repeat(8001)},false,clinicalContextIntakeSections)).toBe(label+' is too long.');
 }
 expect(validateIntake({...answers,legal_routing_answers:''},true,clinicalContextIntakeSections)).not.toBeNull();
 expect(validateIntake({...answers,counseling_reason:'Not applicable'},true,clinicalContextIntakeSections)).toContain('What brings you to counseling');
});

test('staff-only staged preview renders all restored context narratives and completes page nine without a database write',()=>{
 const defaults={...complete,trauma_history:'Not applicable',trauma_history_checklist:JSON.stringify(parseTraumaHistory(''))};
 render(<IntakeForm userId="fictional-preview" initial={null} defaults={defaults} preview/>);
 fireEvent.click(screen.getByRole('tab',{name:'9'}));
 for(const [key,label] of clinicalContextIntakeFields){
  const field=screen.getByRole('textbox',{name:label});
  fireEvent.change(field,{target:{value:'Fictional preview '+key}});
  expect(field).toHaveProperty('value','Fictional preview '+key);
 }
 const mark=screen.getByRole('button',{name:'Mark page complete (preview only)'});
 expect(mark).toHaveProperty('disabled',false);
 fireEvent.click(mark);
 fireEvent.click(screen.getByRole('tab',{name:'10'}));
 expect(screen.getByRole('tab',{name:'9'}).getAttribute('data-page-status')).toBe('saved');
 expect(mock.insert).not.toHaveBeenCalled();
 expect(mock.save).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('tab',{name:'9'}));
 for(const [key,label] of clinicalContextIntakeFields)
  expect(screen.getByRole('textbox',{name:label})).toHaveProperty('value','Fictional preview '+key);
});
test('new patient form activates all seven optional fields in the revised layout',async()=>{
 render(<IntakeForm userId="fictional-patient" initial={null} defaults={{...complete,trauma_history:'Not applicable'}}/>);
 fireEvent.click(screen.getByRole('tab',{name:'9'}));
 for(const [key,label] of clinicalContextIntakeFields){
  const field=screen.getByRole('textbox',{name:label});
  fireEvent.change(field,{target:{value:'Fictional '+key}});
  expect(field).toHaveProperty('value','Fictional '+key);
 }
 expect(mock.save).not.toHaveBeenCalled();
});
test('existing directory draft and revised draft reopen in their own layouts without dropping saved signatures',()=>{
 const initial={patient_id:'fictional-patient',status:'draft' as const,version:4,updated_at:'2026-11-30T00:00:00Z',submitted_at:null,completed_pages:[9,11],answers:{...complete,legal_packet_version:LEGAL_PACKET_VERSION}};
 const view=render(<IntakeForm userId="fictional-patient" initial={initial} defaults={{}}/>);
 fireEvent.click(screen.getByRole('tab',{name:'9'}));
 for(const [,label] of clinicalContextIntakeFields)expect(screen.queryByRole('textbox',{name:label})).toBeNull();
 view.unmount();
 render(<IntakeForm userId="fictional-patient" initial={{...initial,answers:{...initial.answers,legal_packet_version:clinicalContextIntakePacketVersion,family_household:'Fictional saved household'}}} defaults={{}}/>);
 fireEvent.click(screen.getByRole('tab',{name:'9'}));
 expect(screen.getByRole('textbox',{name:clinicalContextIntakeFields[0][1]})).toHaveProperty('value','Fictional saved household');
 fireEvent.click(screen.getByRole('tab',{name:'11'}));
 expect(screen.getByLabelText('Electronic signature for informed treatment consent (if Yes)')).toHaveProperty('value',complete.treatment_signature);
 expect(mock.save).not.toHaveBeenCalled();
});

test('staged clinical context version resolves exact released legal texts and section field inventory without changing the active packet',()=>{
 expect(LEGAL_PACKET_VERSION).toBe('2026-11-02-directory-1');
 expect(isDirectoryLegalPacketVersion(clinicalContextIntakePacketVersion)).toBe(true);
 expect(documentsForVersion(clinicalContextIntakePacketVersion)).toEqual(documentsForVersion(LEGAL_PACKET_VERSION));
 expect(formsForVersion(clinicalContextIntakePacketVersion)).toEqual(formsForVersion(LEGAL_PACKET_VERSION));
 for(const section of intakeSections)
  expect(fieldsForVersion(clinicalContextIntakePacketVersion,section.title)).toEqual(fieldsForVersion(LEGAL_PACKET_VERSION,section.title));
 expect(documentsForVersion('unknown-future-packet')).toBeNull();
 expect(isDirectoryLegalPacketVersion('unknown-future-packet')).toBe(false);
 expect(intakeSectionsForVersion(clinicalContextIntakePacketVersion)).toBe(clinicalContextIntakeSections);
 expect(intakeSectionsForVersion(LEGAL_PACKET_VERSION)).toBe(intakeSections);
});
test('explicit staged clinical packet cannot bypass required directory answers, conditional decisions or length limits',()=>{
 const answers:IntakeAnswers={...complete,legal_packet_version:clinicalContextIntakePacketVersion};
 expect(validateIntake(answers,true)).toBeNull();
 expect(validateIntake({...answers,legal_routing_answers:''},true)).not.toBeNull();
 const routing=JSON.parse(answers.legal_routing_answers);
 routing.answers.telehealth='Yes';
 expect(validateIntake({...answers,legal_routing_answers:JSON.stringify(routing),telehealth_choice:''},true)).not.toBeNull();
 expect(validateIntake({...answers,treatment_signature:''},true)).toContain('informed treatment consent');
 expect(validateIntake({...answers,education_history:'x'.repeat(8001)},false)).toContain('too long');
});

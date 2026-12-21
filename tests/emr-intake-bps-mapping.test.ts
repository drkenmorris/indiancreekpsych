import {expect,test} from 'vitest';
import {intakeSections,intakeSectionsForVersion,retiredMentalHealthFields,retiredContextFields,clinicalContextIntakePacketVersion,clinicalContextIntakeKeys} from '@/lib/patient/intake';
import {bpsNoteDomains,hasIndependentBpsReviewNote,bpsSectionClassification,mapIntakeToBps,mapSavedBpsReportedFields,sanitizeBpsSnapshotAnswers,bpsSnapshotClinicalKeys,bpsSnapshotKeysForPacket,bpsVisibleSourceKeys,distinctBpsQuestionIdentities,validBpsQuestionnaireTopology,approvedBpsQuestionSection,validBpsTimestamp,equalBpsTimestampInstants,validBpsSubmissionChronology,validBpsHistoricalSourceBoundary} from '@/lib/emr/intake-bps';
test('staged clinical-context packet routes seven restored questions without widening protected snapshot fields',()=>{
 const answers=Object.fromEntries(clinicalContextIntakeKeys.map(key=>[key,'FICTIONAL '+key]));
 const report=mapIntakeToBps({...answers,legal_packet_version:clinicalContextIntakePacketVersion,legal_history:'PRIVATE LEGAL',medication_entries:'PRIVATE MEDICATION',trauma_history_checklist:'PRIVATE TRAUMA',insurance_member:'PRIVATE INSURANCE'});
 expect(validBpsQuestionnaireTopology(report.sections,clinicalContextIntakePacketVersion)).toBe(true);
 expect(validBpsQuestionnaireTopology(report.sections,'2026-11-02-directory-1')).toBe(false);
 const fields=report.sections.flatMap(section=>section.fields);
 for(const key of clinicalContextIntakeKeys){
  const matches=fields.filter(field=>field.key===key);
  expect(matches).toHaveLength(1);
  expect(matches[0]).toMatchObject({type:'textarea',reported:true,sourceOnly:false,value:answers[key]});
  expect(bpsSnapshotClinicalKeys.has(key)).toBe(false);
  expect(bpsSnapshotKeysForPacket(clinicalContextIntakePacketVersion).has(key)).toBe(true);
  expect(bpsSnapshotKeysForPacket('2026-11-02-directory-1').has(key)).toBe(false);
 }
 expect(JSON.stringify(report)).not.toContain('PRIVATE LEGAL');
 expect(JSON.stringify(report)).not.toContain('PRIVATE MEDICATION');
 expect(JSON.stringify(report)).not.toContain('PRIVATE TRAUMA');
 expect(JSON.stringify(report)).not.toContain('PRIVATE INSURANCE');
 const previous=mapIntakeToBps({...answers,legal_packet_version:'2026-11-02-directory-1'});
 expect(validBpsQuestionnaireTopology(previous.sections,'2026-11-02-directory-1')).toBe(true);
 expect(previous.sections.flatMap(section=>section.fields).find(field=>field.key==='family_household')?.type).toBe('historical-patient-report');
});
test('versioned BPS questions cannot be reassigned to an unrelated known section',()=>{
 expect(approvedBpsQuestionSection('Presenting concerns and functional impact','counseling_reason')).toBe(true);
 expect(approvedBpsQuestionSection('Safety and risk screening','counseling_reason')).toBe(false);
 expect(approvedBpsQuestionSection('Safety and risk screening','suicidal_thoughts_current')).toBe(true);
 expect(approvedBpsQuestionSection('Medications','medication_entries')).toBe(true);
 expect(approvedBpsQuestionSection('Presenting concerns and functional impact','medication_entries')).toBe(false);
 expect(approvedBpsQuestionSection('Trauma, family, social, educational, and occupational history','family_household')).toBe(true);
 expect(approvedBpsQuestionSection('Not an approved BPS source section','counseling_reason')).toBe(false);
});
test('BPS review source boundary rejects future revisions and a same-version source rewritten without a new attestation',()=>{
 const current='2026-11-12T12:00:00Z';
 const match=(version:number,status:string,at:string)=>validBpsHistoricalSourceBoundary(version,status,at,3,'submitted',current);
 expect(match(3,'submitted','2026-11-12T06:00:00-06:00')).toBe(true);
 expect(match(2,'draft','2026-11-11T12:00:00Z')).toBe(true);
 expect(match(4,'submitted',current)).toBe(false);
 expect(match(3,'draft',current)).toBe(false);
 expect(match(3,'submitted','2026-11-12T11:59:59Z')).toBe(false);
 expect(match(3,'submitted','2026-11-12T12:00:00.000001Z')).toBe(false);
 expect(match(2,'draft','2026-11-12T12:00:00.000001Z')).toBe(false);
});
test('all 21 current and historical sections receive deliberate BPS dispositions',()=>{
 for(const sections of [intakeSections,intakeSectionsForVersion('legacy')]){
  expect(sections).toHaveLength(21);
  expect(new Set(sections.map(section=>section.title)).size).toBe(21);
  const report=mapIntakeToBps({});
  expect(report.sections).toHaveLength(21);
  for(const section of sections)expect(bpsSectionClassification[section.title]).toBeDefined();
 }
});
test('current and historical section mappings retain distinct question identities within each BPS section',()=>{
 for(const version of ['2026-11-02-directory-1', '2026-10-11']){
  const report=mapIntakeToBps({legal_packet_version:version});
  expect(report.sections).toHaveLength(21);
  for(const section of report.sections){
   const keys=section.fields.map(field=>field.key);
   expect(new Set(keys).size,section.title+' ('+version+')').toBe(keys.length);
  }
 }
});
test('BPS never treats unknown explicit questionnaire packet markers as approved historical source versions',()=>{
 for(const packet of ['legacy','2026-11-03-unknown','2030-future-questionnaire'])
  expect(()=>mapIntakeToBps({legal_packet_version:packet,counseling_reason:'PRIVATE_FICTIONAL_REPORT'}))
   .toThrow(/Unrecognized intake questionnaire version/);
 for(const packet of ['', '2026-10-11', '2026-11-02-directory-1'])
  expect(mapIntakeToBps({legal_packet_version:packet,counseling_reason:'Fictional concern'}).sections).toHaveLength(21);
});
test('approved packet-version routing metadata is not reported as an unmapped clinical answer',()=>{
 for(const version of ['2026-10-11','2026-11-02-directory-1']){
  const mapped=mapIntakeToBps({legal_packet_version:version,counseling_reason:'Fictional concern'});
  expect(mapped.sections).toHaveLength(21);
  expect(mapped.unmappedKeys).toEqual([]);
 }
 // Unknown answers still count, but neither schema-shaped nor malformed
 // field identities are returned to the protected BPS review.
 const extra=mapIntakeToBps({legal_packet_version:'2026-11-02-directory-1',
  extra_patient_jane_doe:'fictional report'});
 expect(extra.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
});

test('BPS rejects duplicated source question identities across separate sections',()=>{
 // Each section is individually unique, but the same question is improperly
 // credited to two sections. A clinical review cannot verify this topology.
 const forged=[{fields:[{key:'counseling_reason'}]},{fields:[{key:'counseling_reason'}]}];
 expect(distinctBpsQuestionIdentities(forged)).toBe(false);
 for(const version of ['', '2026-10-11', '2026-11-02-directory-1']){
  const sections=mapIntakeToBps({legal_packet_version:version}).sections;
  expect(distinctBpsQuestionIdentities(sections),version||'legacy blank').toBe(true);
 }
});
test('BPS 21-section topology rejects duplicated otherwise-approved historical patient reports',()=>{
 // A retired field may be appended to its approved section, but it must not
 // appear twice and falsely count as two independently reported answers.
 const answers=Object.fromEntries([...retiredMentalHealthFields,...retiredContextFields].map(([key])=>
  [key,'FICTIONAL_HISTORICAL_PATIENT_REPORT']));
 const report=mapIntakeToBps({...answers,legal_packet_version:'2026-11-02-directory-1'});
 expect(validBpsQuestionnaireTopology(report.sections,'2026-11-02-directory-1')).toBe(true);
 const index=report.sections.findIndex(section=>section.fields.some(field=>field.type==='historical-patient-report'));
 expect(index).toBeGreaterThanOrEqual(0);
 const repeated=report.sections.map(section=>({...section,fields:[...section.fields]}));
 const retired=repeated[index].fields.find(field=>field.type==='historical-patient-report')!;
 repeated[index].fields.push({...retired});
 expect(validBpsQuestionnaireTopology(repeated,'2026-11-02-directory-1')).toBe(false);
});
test('patient answers are mapped to original question labels without implying clinical verification',()=>{
 const report=mapIntakeToBps({counseling_reason:'Patient says low mood',suicidal_thoughts_current:'Yes',guardian_relationship:'Parent',
  trauma_history_checklist:'{"test":true}',roi_authorize:'Yes',private_extra:'unapproved'});
 const concern=report.sections.find(section=>section.title==='Presenting concerns and functional impact')!;
 expect(concern.disposition).toBe('clinical');
 expect(concern.fields.find(field=>field.key==='counseling_reason')?.value).toBe('Patient says low mood');
 expect(report.sections.find(section=>section.title==='Safety and risk screening')?.domain).toContain('safety');
 expect(report.sections.find(section=>section.title==='Authorization to share health information')?.disposition).toBe('reference');
 expect(report.sections.find(section=>section.title==='Trauma, family, social, educational, and occupational history')?.fields.some(f=>f.key==='trauma_history_checklist')).toBe(true);
 expect(report.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
});
test('separate review for medications and medical/substance use prevents silent BPS chart copying',()=>{
 const report=mapIntakeToBps({medication_entries:'{"sample":"reported"}',medical_substance_history:'{"sample":"reported"}'});
 for(const title of ['Medications','Medical & Substance Use History']){
  expect(report.sections.find(s=>s.title===title)?.disposition).toBe('separate-review');
 }
 expect(Object.keys(bpsNoteDomains)).toEqual(['presenting','treatment','medical','safety','family','goals','limitations']);
});

test('saved BPS read-back groups only permitted patient-reported clinical history, not legal or separately reviewed records',()=>{
 const saved=mapSavedBpsReportedFields({
  counseling_reason:'Reported low mood',suicidal_thoughts_current:'Yes',
  protective_factors:'Family support',medication_entries:'Do not expose a medication record',
  roi_authorize:'Yes',insurance_member:'Private insurance ID',unapproved_history:'Unclassified'
 });
 expect(saved.sections.find(s=>s.title==='Presenting concerns and functional impact')?.fields[0]?.value).toBe('Reported low mood');
 expect(saved.sections.find(s=>s.title==='Safety and risk screening')?.fields.map(f=>f.key)).toEqual(['suicidal_thoughts_current','protective_factors']);
 expect(saved.sections.every(s=>s.disposition==='clinical')).toBe(true);
 const readBack=JSON.stringify(saved.sections);
 expect(readBack).not.toContain('Do not expose a medication record');
 expect(readBack).not.toContain('Private insurance ID');
 expect(readBack).not.toContain('roi_authorize');
 expect(saved.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
});


test('protected historical BPS snapshots never transmit medication, structured trauma, insurance or legal answers',()=>{
 const actual=sanitizeBpsSnapshotAnswers({
  counseling_reason:'Reported concern',suicidal_thoughts_current:'Yes',
  guardian_relationship:'Parent',trauma_history:'Reported life event',
  trauma_history_checklist:'{"selections":{"sensitive":"yes"}}',
  treatment_history:'{"private":"structured"}',medication_entries:'Sensitive medication',
  medication_allergy_notes:'Sensitive allergy',medical_substance_history:'Sensitive medical record',
  roi_signature:'Private signature',insurance_member:'Private policy',
  unapproved_history:'Unknown',functional_impact:37
 });
 expect(actual.answers).toEqual({counseling_reason:'Reported concern',suicidal_thoughts_current:'Yes',
  guardian_relationship:'Parent'});
 expect(actual.excludedCount).toBe(10);
 expect(bpsSnapshotClinicalKeys.has('trauma_history_checklist')).toBe(false);
 expect(bpsSnapshotClinicalKeys.has('medication_entries')).toBe(false);
});


test('all 21 intake sections audit source presence without exposing separately reviewed or administrative raw answers',()=>{
 const answers:Record<string,string>={};
 const sections=intakeSectionsForVersion('');
 for(const section of sections)for(const [key] of section.fields)answers[key]='PRIVATE_SOURCE_'+key;
 const report=mapIntakeToBps(answers);
 expect(report.sections).toHaveLength(21);
 for(let i=0;i<sections.length;i++){
  const original=sections[i],audited=report.sections[i];
  expect(audited.title).toBe(original.title);
  expect(audited.answered).toBe(original.fields.length);
  expect(audited.fields.map(field=>field.key)).toEqual(original.fields.map(([key])=>key));
  for(const field of audited.fields){
   expect(field.reported).toBe(true);
   if(audited.disposition!=='clinical'||!bpsVisibleSourceKeys.has(field.key)||['treatment-history','medications','medical-substance','trauma-history','legal-routing','dsm-version'].includes(field.type)){
    expect(field.sourceOnly).toBe(true);
    expect(field.value).toBe('Recorded in protected source; not copied into BPS.');
    expect(field.value).not.toContain('PRIVATE_SOURCE_');
   }else{
    expect(field.sourceOnly).toBe(false);
    expect(field.value).toBe('PRIVATE_SOURCE_'+field.key);
   }
  }
 }
 const apiPayload=JSON.stringify(report);
 for(const secret of ['PRIVATE_SOURCE_insurance_member','PRIVATE_SOURCE_medication_entries',
  'PRIVATE_SOURCE_medication_allergy_notes','PRIVATE_SOURCE_treatment_history',
  'PRIVATE_SOURCE_trauma_history_checklist','PRIVATE_SOURCE_roi_signature',
  'PRIVATE_SOURCE_medical_substance_history'])expect(apiPayload).not.toContain(secret);
 expect(apiPayload).toContain('PRIVATE_SOURCE_counseling_reason');
});
test('structured source is never echoed through historical clinical BPS readback',()=>{
 const result=mapSavedBpsReportedFields({counseling_reason:'Reported concern',
  treatment_history:'PRIVATE_STRUCTURED_HISTORY',trauma_history_checklist:'PRIVATE_STRUCTURED_TRAUMA',
  medication_entries:'PRIVATE_STRUCTURED_MEDICATION',insurance_member:'PRIVATE_POLICY'});
 const wire=JSON.stringify(result.sections);
 for(const secret of ['PRIVATE_STRUCTURED_HISTORY','PRIVATE_STRUCTURED_TRAUMA',
  'PRIVATE_STRUCTURED_MEDICATION','PRIVATE_POLICY'])expect(wire).not.toContain(secret);
 expect(wire).toContain('Reported concern');
});


test('directory-era 21-section intake fields receive the same source-only privacy controls',()=>{
 const legal_packet_version='2026-11-02-directory-1';
 const sections=intakeSectionsForVersion(legal_packet_version);
 const answers:Record<string,string>={legal_packet_version};
 for(const section of sections)for(const [key] of section.fields)answers[key]='PRIVATE_DIRECTORY_'+key;
 const report=mapIntakeToBps(answers);
 expect(sections).toHaveLength(21);
 expect(report.sections).toHaveLength(21);
 for(let i=0;i<sections.length;i++){
  expect(report.sections[i].title).toBe(sections[i].title);
  expect(report.sections[i].fields.map(field=>field.key)).toEqual(sections[i].fields.map(([key])=>key));
  expect(report.sections[i].answered).toBe(sections[i].fields.length);
  for(const field of report.sections[i].fields){
   const separate=report.sections[i].disposition!=='clinical'||!bpsVisibleSourceKeys.has(field.key)||
    ['treatment-history','medications','medical-substance','trauma-history','legal-routing','dsm-version'].includes(field.type);
   expect(field.sourceOnly).toBe(separate);
   expect(field.value).toBe(separate?'Recorded in protected source; not copied into BPS.':'PRIVATE_DIRECTORY_'+field.key);
  }
 }
 const wire=JSON.stringify(report);
 for(const secret of ['PRIVATE_DIRECTORY_insurance_member','PRIVATE_DIRECTORY_medication_entries',
  'PRIVATE_DIRECTORY_trauma_history_checklist','PRIVATE_DIRECTORY_treatment_signature'])
  expect(wire).not.toContain(secret);
});


test('ten non-active retired clinical responses stay routed without duplicating active medication history',()=>{
 const retired=[...retiredMentalHealthFields,...retiredContextFields].filter(([key])=>key!=='prior_psychiatric_medications');
 expect(retired).toHaveLength(10);
 const answers:Record<string,string>={counseling_reason:'Current presenting concern',unexpected_code:'Unmapped private answer'};
 for(const [key] of retired)answers[key]='Historical patient report for '+key;
 const report=mapIntakeToBps(answers);
 expect(report.sections).toHaveLength(21);
 const historical=report.sections.flatMap(section=>section.fields.filter(field=>field.type==='historical-patient-report')
  .map(field=>({...field,domain:section.title,disposition:section.disposition})));
 expect(historical).toHaveLength(10);
 for(const [key] of retired){
  const item=historical.find(field=>field.key===key);
  expect(item,'Unrouted retired clinical field: '+key).toBeDefined();
  expect(item?.disposition).toBe('clinical');
  expect(item?.reported).toBe(true);
  const protectedLegacy=key==='prior_psychiatric_medications'||key==='legal_history';
  expect(item?.sourceOnly).toBe(protectedLegacy);
  expect(item?.label).toContain('Historical patient report');
  expect(item?.value).toBe(protectedLegacy?'Recorded in protected source; not copied into BPS.':'Historical patient report for '+key);
  if(protectedLegacy)expect(JSON.stringify(report)).not.toContain('Historical patient report for '+key);
  expect(report.unmappedKeys).not.toContain(key);
 }
 expect(historical.filter(field=>field.domain==='Mental health treatment history')).toHaveLength(1);
 expect(historical.filter(field=>field.domain==='Trauma, family, social, educational, and occupational history')).toHaveLength(9);
 expect(report.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
 // The database snapshot remains explicitly allowlisted: displaying historical
 // patient testimony never silently creates a clinician fact or signed BPS record.
 const snapshot=sanitizeBpsSnapshotAnswers(answers);
 expect(snapshot.answers).toEqual({counseling_reason:'Current presenting concern',...Object.fromEntries(clinicalContextIntakeKeys.map(key=>[key,answers[key]]))});
 for(const [key] of retired)if(!clinicalContextIntakeKeys.some(approved=>approved===key))expect(snapshot.answers).not.toHaveProperty(key);
 expect(snapshot.excludedCount).toBe(4);
});
test('retired intake fields stay absent when not reported and blanks cannot imply a negative history',()=>{
 const report=mapIntakeToBps({psychiatric_hospitalizations:' ',legal_history:''});
 expect(report.sections).toHaveLength(21);
 expect(report.sections.flatMap(section=>section.fields).filter(field=>field.type==='historical-patient-report')).toHaveLength(0);
 expect(report.unmappedKeys).toEqual([]);
});


test('the server BPS mapper withholds unexpected emergency contact and administrative raw values even when inside a clinical section',()=>{
 const secretName='CONFIDENTIAL_EMERGENCY_CONTACT_NAME';
 const secretPhone='CONFIDENTIAL_EMERGENCY_CONTACT_PHONE';
 const report=mapIntakeToBps({
  emergency_contact_name:secretName,emergency_contact_phone:secretPhone,
  counseling_reason:'Fictional presenting concern',guardian_relationship:'Parent'
 });
 const fields=report.sections.flatMap(section=>section.fields);
 for(const [key,secret] of [['emergency_contact_name',secretName],['emergency_contact_phone',secretPhone]]){
  const field=fields.find(item=>item.key===key);
  expect(field?.reported).toBe(true);
  expect(field?.sourceOnly).toBe(true);
  expect(field?.value).toContain('protected source');
  expect(JSON.stringify(report)).not.toContain(secret);
 }
 expect(fields.find(field=>field.key==='guardian_relationship')?.value).toBe('Parent');
 expect(fields.find(field=>field.key==='counseling_reason')?.value).toBe('Fictional presenting concern');
});

test('BPS attestation comparisons preserve microseconds and normalize timezone offsets',()=>{
 const receipt='2026-11-10T09:00:00.000001Z';
 const equivalent='2026-11-10T03:00:00.000001-06:00';
 const editedLater='2026-11-10T09:00:00.000002Z';
 expect(equalBpsTimestampInstants(receipt,equivalent)).toBe(true);
 expect(equalBpsTimestampInstants(receipt,editedLater)).toBe(false);
 expect(equalBpsTimestampInstants('not-a-date',receipt)).toBe(false);
 expect(validBpsSubmissionChronology('submitted',equivalent,receipt)).toBe(true);
 expect(validBpsSubmissionChronology('submitted',editedLater,receipt)).toBe(false);
 expect(validBpsSubmissionChronology('submitted',receipt,editedLater)).toBe(true);
 // RFC3339 fractions may contain more than six digits; never truncate a
 // later source edit to the same JavaScript millisecond as its attestation.
 expect(validBpsSubmissionChronology('submitted',
  '2026-11-10T09:00:00.000000001Z','2026-11-10T09:00:00Z')).toBe(false);
 expect(validBpsSubmissionChronology('draft','2026-11-10T09:00:00.000002Z',null)).toBe(true);
 expect(validBpsSubmissionChronology('draft','2026-11-10T09:00:00.000002Z',receipt)).toBe(false);
 expect(validBpsSubmissionChronology('revoked',receipt,null)).toBe(false);
});

test('BPS refuses RFC3339 unknown local offset receipts despite Date.parse accepting them',()=>{
 const unknown='2026-11-20T12:00:00-00:00';
 // Negative zero denotes an unknown local timezone, not verified UTC.
 expect(Number.isFinite(Date.parse(unknown))).toBe(true);
 expect(validBpsTimestamp(unknown)).toBe(false);
 expect(equalBpsTimestampInstants(unknown,'2026-11-20T12:00:00Z')).toBe(false);
 expect(validBpsSubmissionChronology('submitted',unknown,unknown)).toBe(false);
 expect(validBpsHistoricalSourceBoundary(1,'submitted',unknown,1,'submitted',unknown)).toBe(false);
 for(const known of ['2026-11-20T12:00:00+00:00','2026-11-20T12:00:00Z']){
  expect(validBpsTimestamp(known)).toBe(true);
  expect(equalBpsTimestampInstants(known,'2026-11-20T12:00:00Z')).toBe(true);
 }
});

test('BPS provenance rejects impossible UTC offsets even when Date.parse accepts them',()=>{
 // Distorted source timestamps could otherwise pass a chronology check while
 // representing a civil offset unavailable to clinical/database systems.
 for(const stamp of [
  '2026-11-20T12:00:00+14:01','2026-11-20T12:00:00-12:01',
  '2026-11-20T12:00:00-13:00','2026-11-20T12:00:00-14:00',
  '2026-11-20T12:00:00+15:00','2026-11-20T12:00:00+23:59'
 ]){
  expect(Number.isFinite(Date.parse(stamp)),stamp).toBe(true);
  expect(validBpsTimestamp(stamp),stamp).toBe(false);
  expect(equalBpsTimestampInstants(stamp,stamp)).toBe(false);
  expect(validBpsSubmissionChronology('submitted',stamp,stamp)).toBe(false);
  expect(validBpsHistoricalSourceBoundary(1,'submitted',stamp,1,'submitted',stamp)).toBe(false);
 }
 for(const stamp of [
  '2026-11-20T12:00:00+14:00','2026-11-20T12:00:00-12:00',
  '2026-11-20T12:00:00+13:45',
  '2026-11-20T12:00:00-06:00','2026-11-20T12:00:00Z'
 ]){
  expect(validBpsTimestamp(stamp),stamp).toBe(true);
  expect(equalBpsTimestampInstants(stamp,stamp)).toBe(true);
 }
});

test('BPS source provenance rejects the PostgreSQL-incompatible year zero while retaining valid leap dates',()=>{
 for(const at of ['0000-01-01T00:00:00Z','0000-02-29T00:00:00Z']){
  // JavaScript permits astronomical year zero; PostgreSQL clinical timestamps do not.
  expect(Number.isFinite(Date.parse(at))).toBe(true);
  expect(validBpsTimestamp(at)).toBe(false);
  expect(equalBpsTimestampInstants(at,at)).toBe(false);
  expect(validBpsSubmissionChronology('submitted',at,at)).toBe(false);
  expect(validBpsHistoricalSourceBoundary(1,'submitted',at,1,'submitted',at)).toBe(false);
 }
 expect(validBpsTimestamp('0001-01-01T00:00:00Z')).toBe(true);
 expect(validBpsTimestamp('2024-02-29T12:00:00Z')).toBe(true);
 expect(validBpsTimestamp('2023-02-29T12:00:00Z')).toBe(false);
});

test('unknown BPS field identities containing fictional private text are counted but never echoed',()=>{
 const malformedName='FICTIONAL_PERSON 123-45-6789 confidential source';
 const report=mapIntakeToBps({counseling_reason:'Reported concern',[malformedName]:'Reported response'});
 expect(report.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
 expect(JSON.stringify(report)).not.toContain(malformedName);
 const history=mapSavedBpsReportedFields({counseling_reason:'Reported concern',[malformedName]:'Historical value'});
 expect(history.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
 expect(JSON.stringify(history)).not.toContain(malformedName);
 // Schema-shaped unknown names can contain a patient's identity or policy
 // number. Neither the current source nor saved-history readback may echo them.
 const shapedName='fictional_patient_jane_doe_birthdate_19800101';
 const shapedPolicy='insurance_member_fictional_policy_1234';
 const shaped=mapIntakeToBps({unknown_form_field_1:'yes',
  [shapedName]:'fictional report',[shapedPolicy]:'fictional report'});
 expect(shaped.unmappedKeys).toEqual(Array(3).fill('[unrecognized source field name withheld]'));
 expect(JSON.stringify(shaped)).not.toContain(shapedName);
 expect(JSON.stringify(shaped)).not.toContain(shapedPolicy);
 const saved=mapSavedBpsReportedFields({[shapedName]:'fictional report'});
 expect(saved.unmappedKeys).toEqual(['[unrecognized source field name withheld]']);
 expect(JSON.stringify(saved)).not.toContain(shapedName);
});

test('free-text trauma narrative remains protected from BPS source rendering regardless of textarea type',()=>{
 const confidential='PRIVATE_FICTIONAL_TRAUMA_NARRATIVE';
 const mapped=mapIntakeToBps({trauma_history:confidential});
 const field=mapped.sections.find(section=>section.title==='Trauma, family, social, educational, and occupational history')
  ?.fields.find(entry=>entry.key==='trauma_history');
 expect(field?.type).toBe('textarea');
 expect(field?.reported).toBe(true);
 expect(field?.sourceOnly).toBe(true);
 expect(field?.value).toContain('protected source');
 expect(bpsVisibleSourceKeys.has('trauma_history')).toBe(false);
 expect(JSON.stringify(mapped)).not.toContain(confidential);
 const history=mapSavedBpsReportedFields({trauma_history:confidential});
 expect(JSON.stringify(history)).not.toContain(confidential);
 // Existing historical records are not rewritten; the current clinical snapshot
 // allowlist must exclude trauma narratives from any NEW general BPS saves.
 expect(bpsSnapshotClinicalKeys.has('trauma_history')).toBe(false);
 const sanitized=sanitizeBpsSnapshotAnswers({trauma_history:confidential,counseling_reason:'Fictional concern'});
 expect(sanitized.answers).toEqual({counseling_reason:'Fictional concern'});
 expect(sanitized.excludedCount).toBe(1);
 expect(sanitized.withheldProtectedCount).toBe(1);
 expect(JSON.stringify(sanitized)).not.toContain(confidential);
});

// Fictional text only. A format-only note must not satisfy a clinician attestation.
test('invisible formatting alone does not constitute independent BPS clinician documentation',()=>{
 for(const text of ['\u200b','\u2060\u200e','\u202e\u2066\u2069','\u00ad\u034f\u061c\u180e','\ufeff\u200b \n\t','\ufe0f','\ufe00\ufe0e\ufe0f','\ufe0e\ufe0f \n','\u{E0100}','\u{E01EF} \n','\u{E0100}\ufe0f\u{E01EF} \n'])
  expect(hasIndependentBpsReviewNote({presenting:text})).toBe(false);
 expect(hasIndependentBpsReviewNote({presenting:'\u200b \n\t',limitations:'Independent fictional follow-up: verify source.'})).toBe(true);
 expect(hasIndependentBpsReviewNote({presenting:'Patient\u200d-reported fictional context'})).toBe(true);
 expect(hasIndependentBpsReviewNote({presenting:'Fictional clinician observation \u{E0100}\u{E01EF}'})).toBe(true);
});

test('complete 21-section source inventory is verified for both approved layouts and eligible retired patient reports',()=>{
 for(const version of ['2026-10-11','2026-11-02-directory-1']){
  const mapped=mapIntakeToBps({legal_packet_version:version,counseling_reason:'FICTIONAL_SOURCE'});
  expect(validBpsQuestionnaireTopology(mapped.sections,version)).toBe(true);
 }
 const historical=mapIntakeToBps({
  legal_packet_version:'2026-10-11',
  prior_psychiatric_medications:'FICTIONAL_LEGACY_SOURCE'
 });
 expect(validBpsQuestionnaireTopology(historical.sections,'2026-10-11')).toBe(true);
});

test.each([
 'missing unanswered question',
 'changed question label',
 'changed question type',
 'reordered questions',
 'unrecognized historical extra',
 'reordered sections'
])('21 section headings cannot conceal a %s before clinician attestation',variant=>{
 const version='2026-11-02-directory-1';
 const sections=mapIntakeToBps({legal_packet_version:version}).sections;
 const section=sections.find(item=>item.fields.length>1)!;
 expect(section).toBeDefined();
 if(variant==='missing unanswered question')section.fields.pop();
 if(variant==='changed question label')section.fields[0].label='Forged patient source question';
 if(variant==='changed question type')section.fields[0].type='text-forged';
 if(variant==='reordered questions')[section.fields[0],section.fields[1]]=[section.fields[1],section.fields[0]];
 if(variant==='unrecognized historical extra')section.fields.push({
  key:'fabricated_patient_question',label:'Historical patient report — Fabricated',
  type:'historical-patient-report',value:'FICTIONAL_FORGED',sourceOnly:false,reported:true
 });
 if(variant==='reordered sections')[sections[0],sections[1]]=[sections[1],sections[0]];
 expect(sections).toHaveLength(21);
 expect(validBpsQuestionnaireTopology(sections,version)).toBe(false);
});


test('invalid historical snapshot Unicode is withheld without rewriting the original clinical record',()=>{
 const clean='Fictional observation 🤝 cafe\u0301 日本語';
 for(const malformed of ['FICTIONAL_NUL\u0000X','FICTIONAL_HIGH\uD800X','FICTIONAL_LOW\uDC00X']){
  const snapshot=sanitizeBpsSnapshotAnswers({
   counseling_reason:malformed,suicidal_thoughts_current:'Yes'
  });
  expect(snapshot.answers).toEqual({suicidal_thoughts_current:'Yes'});
  expect(snapshot.excludedCount).toBe(1);
  expect(snapshot.withheldProtectedCount).toBe(0);
  expect(JSON.stringify(snapshot)).not.toContain('FICTIONAL_');
 }
 const valid=sanitizeBpsSnapshotAnswers({counseling_reason:clean});
 expect(valid.answers).toEqual({counseling_reason:clean});
 expect(valid.excludedCount).toBe(0);
});

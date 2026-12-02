import {riskScreeningFields,riskScreeningTitle} from './risk-screening';
import {DSM_INTAKE_VERSION_KEY,validateDsmVersion} from '../clinical-tests/dsm/entry-choice';
import {LEGAL_ROUTING_KEY,validateLegalRouting,parseLegalRouting} from './legal-routing';
import {TRAUMA_CHECKLIST_KEY,validateTraumaHistory} from './trauma-history';
import {validateLegalDates,CLINICAL_CONTEXT_PACKET_VERSION,isDirectoryLegalPacketVersion} from './legal-documents';
import {MEDICAL_SUBSTANCE_KEY,validateMedicalSubstance} from './medical-substance';
import {MEDICATION_ENTRIES_KEY,validateMedications,validateMedicationAllergies,allergyStatuses} from './medications';
import {TREATMENT_HISTORY_KEY,validateTreatmentHistory} from './treatment-history';
export type IntakeField = readonly [key:string,label:string,type:string,required?:boolean,options?:readonly string[]];

// Retained for read-only review of older submissions; absent from active questionnaires.
export const retiredMentalHealthFields:readonly IntakeField[]=[
 ['prior_psychiatric_medications','Past psychiatric medications and response / side effects','textarea'],
 ['psychiatric_hospitalizations','Psychiatric hospitalizations, crisis stabilization, or emergency evaluations','textarea'],
 ['family_mental_health_history','Family history of mental health conditions, suicide, or substance-use problems','textarea']
];

export const retiredContextFields:readonly IntakeField[]=[
  ['family_household','Current household, family, and important relationships','textarea'],['social_supports','Friends, family, community, faith, or other supports','textarea'],
  ['education_history','Education, learning difficulties, or school concerns','textarea'],['employment_history','Employment / occupation and current work concerns','textarea'],
  ['military_history','Military service / veteran status, if applicable','textarea'],['legal_history','Current or past legal involvement that may affect treatment','textarea'],
  ['cultural_spiritual_factors','Cultural, spiritual, religious, identity, or community factors important to your care','textarea'],['strengths_interests','Personal strengths, interests, and coping resources','textarea']
];

const yesNo=['No','Yes'] as const;
const yesNoUnsure=['No','Yes','Unsure'] as const;

const impactChoices=['Not at all','A little','Moderately','Quite a bit','Extremely','I don’t know'] as const;
const originalIntakeSections:{title:string;description?:string;fields:readonly IntakeField[]}[]=[
 {title:'Demographics and contact information',description:'Basic identifying and contact information used for your care and billing.',fields:[
  ['full_name','Full legal name','text',true],['preferred_name','Preferred name','text'],['date_of_birth','Date of birth','date',true],
  ['sex_at_birth','Sex assigned at birth','select',false,['Female','Male','Intersex','Prefer not to answer']],['gender_identity','Gender identity','text'],['pronouns','Pronouns','text'],
  ['marital_status','Marital / relationship status','text'],['primary_language','Primary language','text'],['interpreter_needed','Do you need an interpreter?','select',false,yesNoUnsure],
  ['address','Street address','text',true],['address2','Apartment / unit','text'],['city','City','text',true],['state','State','text',true],['postal_code','ZIP code','text',true],
  ['phone','Phone number','tel',true],['email','Contact email','email',true],['contact_preference','Preferred contact method','select',false,['Email','Phone','Text message','Patient portal','Any of these']],
  ['safe_voicemail','May we leave a voicemail that identifies Indian Creek Psychological Services?','select',false,yesNo],
  ['preferred_pharmacy','Preferred pharmacy and location','text']
 ]},
 {title:'Emergency contact, guardian, and responsible party',description:'Information used for emergency contact and, when applicable, legal or financial responsibility.',fields:[
  ['emergency_contact_name','Emergency contact name','text',true],['emergency_contact_relationship','Relationship to you','text',true],['emergency_contact_phone','Emergency contact phone','tel',true],
  ['emergency_contact_permission','May we contact this person in an emergency?','select',true,yesNo],
  ['guardian_name','Parent / guardian / legal representative name, if applicable','text'],['guardian_relationship','Guardian relationship','text'],['guardian_phone','Guardian phone','tel'],
  ['custody_notes','Custody, guardianship, power-of-attorney, or other legal decision-making information','textarea']
 ]},
 {title:'Insurance and benefits information',description:'Information from your insurance card or benefits statement. Coverage and patient-responsibility amounts are estimates until verified by the payer.',fields:[
  ['insurance_coverage','How will you pay for care?','select',true,['insured','self-pay','unsure']],['insurance_carrier','Primary insurance carrier','text'],
  ['insurance_type','Primary plan type','select',false,['PPO','POS','HMO','EPO','HDHP','Medicare','Medicaid','Medicare Advantage','TRICARE','Other','I don’t know']],
  ['insurance_member','Member / subscriber ID','text'],['insurance_group','Group number','text'],['insurance_phone','Behavioral-health / provider-services phone number','tel'],
  ['policyholder_name','Policyholder / subscriber name','text'],['policyholder_relationship','Relationship to policyholder','text'],['policyholder_dob','Policyholder date of birth','date'],['policyholder_employer','Policyholder employer, if applicable','text'],
  ['medicare_beneficiary_id','Medicare Beneficiary Identifier (MBI), if applicable','text'],['medicaid_id','Medicaid member ID, if applicable','text'],['medicaid_state','Medicaid state / program, if applicable','text'],
  ['insurance_effective_date','Coverage effective date, if known','date'],['referral_required','Does your plan require a referral?','select',false,yesNoUnsure],['referral_provider','Referring provider / referral source','text'],
  ['authorization_required','Does your plan require prior authorization?','select',false,yesNoUnsure],['authorization_number','Authorization number, if known','text'],['authorized_visits','Number of visits authorized, if known','text'],
  ['secondary_insurance','Do you have secondary insurance?','select',false,yesNoUnsure],['secondary_carrier','Secondary insurance carrier','text'],['secondary_member','Secondary member ID','text'],['secondary_group','Secondary group number','text'],
  ['deductible','Annual deductible','text'],['deductible_met','Deductible met so far this plan year','text'],['copay','Copay per visit','text'],['coinsurance','Coinsurance percentage you pay','text'],
  ['insurance_notes','Other insurance, coordination-of-benefits, or billing information','textarea']
 ]},
 {title:'Presenting concerns and functional impact',description:'Choose the answers that best describe your main concern. Use the text boxes to tell us what brought you in and what you want from counseling.',fields:[
  ['counseling_reason','What brings you to counseling now?','textarea',true],
  ['concern_onset','How did your main concern begin?','select',false,['Suddenly','Gradually','It comes and goes','It has been present as long as I can remember','I don’t know']],
  ['concern_duration','How long have these concerns been present?','select',false,['Less than 1 month','1 to less than 3 months','3 to less than 6 months','6 months to less than 1 year','1 to less than 2 years','2 years or more','I don’t know']],
  ['precipitating_events','Was there a recent event or change related to seeking care?','select',false,['No clear event or change','Relationship or family change','Work or school change','Loss or bereavement','Health change or injury','Financial or housing stress','A distressing or traumatic event','Several events or changes','Other','I don’t know','Prefer to discuss in session']],
  ['symptom_frequency','How often are the main symptoms occurring?','select',false,['Nearly all the time','Daily','Several days a week','About once a week','Less than once a week','Varies','I don’t know']],
  ['symptom_severity','How severe do the symptoms feel?','select',false,['Mild','Moderate','Severe','Varies / unsure']],
  ['functional_impact','Overall, how much do these concerns interfere with daily life?','select',true,impactChoices],
  ['sleep','How has your sleep been affected?','select',false,['No change','Trouble falling asleep','Trouble staying asleep or waking too early','Sleeping more than usual','Sleep feels unrefreshing','Several changes','Other','I don’t know']],
  ['appetite','How have your appetite or weight changed?','select',false,['No change','Eating less or losing weight','Eating more or gaining weight','Changes in both directions','Other','I don’t know']],
  ['energy','How have your energy or motivation changed?','select',false,['No change','Less energy or motivation','More energy or restlessness','Varies','Other','I don’t know']],
  ['concentration','How much difficulty are you having with attention or concentration?','select',false,impactChoices],
  ['work_school_impact','How much do these concerns affect work or school?','select',false,[...impactChoices,'Not applicable']],
  ['relationship_impact','How much do these concerns affect your relationships?','select',false,[...impactChoices,'Not applicable']],
  ['daily_living_impact','How much do these concerns affect self-care, household tasks, or other daily activities?','select',false,impactChoices],
  ['counseling_goals','What would you like to achieve through counseling?','textarea',true]
 ]},
 {title:'Mental health treatment history',description:'Prior treatment and responses help your clinician understand what has and has not been useful.',fields:[
  [TREATMENT_HISTORY_KEY,'Counseling / Psychiatric History','treatment-history'],
  ['prior_mental_health_treatment','Have you received counseling, psychotherapy, psychiatric care, or psychological services before?','select',true,yesNoUnsure],
  ['prior_therapists','Prior therapists, psychiatrists, clinics, approximate dates, and what was helpful','textarea'],['prior_diagnoses','Prior mental health or behavioral diagnoses','textarea'],
  ['self_harm_history','Past self-harm or non-suicidal self-injury','textarea'],
  ['suicide_attempt_history','Past suicide attempts or suicide-related emergency care','textarea'],

 ]},
 {title:'Medications',description:'Current and past medications, prescribing clinicians, and medication allergies or reactions.',fields:[
  [MEDICATION_ENTRIES_KEY,'Medications you currently take','medications'],
  ['medication_allergy_status','Medication Allergy Status','select',false,allergyStatuses],
  ['medication_allergy_notes','Medication Allergies / Reactions','textarea'],
  ['prior_psychiatric_medications','Medications that helped in the past and that you no longer take','textarea'],
  ['medications_current','Additional medication information / previously recorded medication list','textarea']
 ]},
 {title:'Medical & Substance Use History',description:'Your reported medical conditions, care, health impact, substance use, and treatment or recovery history.',fields:[[MEDICAL_SUBSTANCE_KEY,'Medical & Substance Use History','medical-substance']]},
 {title:riskScreeningTitle,description:'These questions help us identify urgent safety needs. This electronic form is not continuously monitored.',fields:riskScreeningFields},
 {title:'Trauma, family, social, educational, and occupational history',description:'Social context and life experiences can affect symptoms, coping, and treatment goals.',fields:[
  ['trauma_history','Significant trauma, abuse, loss, violence, or other adverse experiences you want your clinician to know about','textarea'],
  [TRAUMA_CHECKLIST_KEY,'Trauma History','trauma-history']
 ]},
 {title:'Communication and confidential-contact preferences',description:'Tell us how we may communicate with you. You may request reasonable alternative means or locations for confidential communications.',fields:[
  ['comm_phone_calls','May we call your primary phone?','select',true,yesNo],['comm_voicemail','May we leave voicemail?','select',true,yesNo],
  ['comm_voicemail_detail','If voicemail is allowed, what may we say?','select',false,['Practice name and callback number only','Appointment date/time only','Billing information','General clinical coordination','Do not leave details']],
  ['comm_text','May we send text messages?','select',true,yesNo],['comm_email','May we send email?','select',true,yesNo],['comm_portal','May we send patient-portal messages?','select',true,yesNo],
  ['comm_mail','May we send postal mail to your listed address?','select',true,yesNo],['comm_other_number','Alternative safe phone number, if any','tel'],['comm_other_address','Alternative safe mailing address, if any','textarea'],
  ['comm_restrictions','Other communication restrictions or privacy requests','textarea']
 ]},
 {title:'Consent to Counseling and Informed Treatment',description:'Review informed consent, clinical benefits and risks, clinician qualifications, confidentiality and alternatives.',fields:[
  ['treatment_consent','Decision about outpatient counseling','select',true,['Yes, I consent to outpatient counseling','I need to discuss this before consenting']],
  ['treatment_questions','Questions or concerns to discuss with the clinician','textarea'],
  ['treatment_signature','Electronic signature for informed treatment consent (if Yes)','text'],
  ['treatment_signature_date','Date signed (if Yes)','date']
 ]},
 {title:'Financial Agreement and Good Faith Estimate',description:'Review rates, insurance obligations and self-pay estimate rights; actual practice fees must be separately supplied.',fields:[
  ['financial_review','Financial information review','select',true,['I reviewed this information','I request fee clarification before treatment']],
  ['financial_questions','Questions about charges, coverage or a Good Faith Estimate','textarea'],
  ['financial_signature','Electronic signature acknowledging financial information (if reviewed)','text'],
  ['financial_signature_date','Date signed (if reviewed)','date']
 ]},
 {title:'Telehealth Informed Consent',description:'Optional remote-session consent; declining does not affect possible in-person counseling.',fields:[
  ['telehealth_choice','Telehealth preference','select',false,['Yes, I consent to telehealth','No, in-person care only','Discuss before deciding']],
  ['telehealth_questions','Telehealth privacy, access or accommodation questions','textarea'],
  ['telehealth_signature','Electronic signature authorizing telehealth (if Yes)','text'],
  ['telehealth_signature_date','Date signed (if Yes)','date']
 ]},
 {title:'Electronic Communications and Patient Portal',description:'Separate patient communication preferences remain in the earlier communications section.',fields:[
  ['electronic_choice','Electronic documents and portal preference','select',false,['I agree to electronic intake and portal use','I request paper intake']],
  ['electronic_questions','Questions about electronic communication or alternative delivery','textarea'],
  ['electronic_signature','Electronic signature agreeing to electronic intake (if Yes)','text'],
  ['electronic_signature_date','Date signed (if Yes)','date']
 ]},
 {title:'Legal Representative and Minor Consent',description:'Complete representative authority only when someone signs for the patient. Staff must verify capacity and legal limits.',fields:[
  ['representative_signer','Who is signing this intake?','select',false,['Patient signing for myself','Parent/guardian/authorized representative']],
  ['representative_name','Representative full name (if applicable)','text'],
  ['representative_authority','Relationship and legal authority to act (if applicable)','textarea'],
  ['representative_signature','Representative electronic signature (if applicable)','text'],
  ['representative_signature_date','Representative date signed (if applicable)','date']
 ]},
 {title:'Notice of Privacy Practices acknowledgment',description:'This acknowledges receipt or availability of the practice Notice of Privacy Practices. It is not a blanket authorization to disclose your information.',fields:[
  ['npp_received','Did you receive or review the Notice of Privacy Practices? (You may decline to acknowledge without refusing care.)','select',true,['Yes','Decline acknowledgment']],
  ['npp_questions','Questions or concerns about the privacy notice','textarea'],['npp_signature','Signature acknowledging receipt (only if Yes)','text'],['npp_signature_date','Date acknowledged (only if Yes)','date']
 ]},
 {title:'Authorization to share health information',description:'Optional. Complete this section only if you want Indian Creek Psychological Services to disclose information to a family member, loved one, attorney, school, employer, physician, or other professional. Psychotherapy notes are not included in this authorization.',fields:[
  ['roi_authorize','Do you want to authorize a disclosure to another person or organization?','select',false,['No','Yes']],['roi_discloser','Person or organization authorized to disclose information (if Yes)','text'],
  ['roi_recipient_name','Person / organization authorized to receive information','text'],['roi_recipient_relationship','Relationship / organization type','text'],['roi_recipient_phone','Recipient phone','tel'],['roi_recipient_email','Recipient email / secure destination','email'],
  ['roi_information_scope','Information that may be disclosed','textarea'],['roi_information_exclusions','Information that must NOT be disclosed','textarea'],
  ['roi_purpose','Purpose of disclosure','text'],['roi_expiration','Authorization expiration date or event','text'],
  ['roi_direction','Direction of exchange','select',false,['Indian Creek may disclose to recipient','Recipient may disclose to Indian Creek','Two-way exchange']],
  ['roi_revocation_ack','I understand I may revoke this authorization in writing, except to the extent action has already been taken in reliance on it.','select',false,['Yes']],
  ['roi_voluntary_ack','I understand treatment/payment generally may not be conditioned on signing this optional authorization, and information disclosed to some recipients may be subject to redisclosure.','select',false,['Yes']],
  ['roi_signature','Electronic signature — type your full legal name','text'],['roi_signature_date','Date signed','date'],['roi_representative_capacity','If representative signs, describe their legal authority','text']
 ]},
 {title:'Optional consent for Part 2 substance-use records',description:'Only for records legally subject to 42 CFR Part 2. This consent is separate from the general HIPAA release and may require clinical-office review.',fields:[
  ['part2_authorize','Authorize a specific use or disclosure of Part 2 substance-use records?','select',false,['No','Yes']],
  ['part2_discloser','Part 2 program / holder authorized to disclose (if Yes)','text'],
  ['part2_recipient','Named recipient(s) or lawful recipient class (if Yes)','text'],
  ['part2_scope','Specific substance-use records to disclose (if Yes)','textarea'],
  ['part2_purpose','Purpose for the Part 2 consent (if Yes)','select',false,['Treatment, payment and health care operations','Specific purpose']],
  ['part2_purpose_details','If specific purpose, describe it','textarea'],
  ['part2_expiration','Expiration date or event relating to patient/purpose','text'],
  ['part2_revocation_ack','I understand I can revoke in writing subject to permitted reliance','select',false,['Yes']],
  ['part2_signature','Separate Part 2 consent signature (if Yes)','text'],['part2_signature_date','Date signed (if Yes)','date'],
  ['part2_representative_capacity','If representative signs, describe authority','text']
 ]},
 {title:'Separate consent for SUD counseling notes',description:'Optional and independent consent for separately maintained substance-use disorder counseling notes when Part 2 applies.',fields:[
  ['sud_notes_authorize','Authorize disclosure of separate SUD counseling notes?','select',false,['No','Yes']],
  ['sud_notes_discloser','Part 2 program / holder authorized to disclose (if Yes)','text'],
  ['sud_notes_recipient','Intended person or organization receiving SUD counseling notes','text'],
  ['sud_notes_scope','Specific notes covered','textarea'],
  ['sud_notes_purpose','Purpose of this disclosure','text'],
  ['sud_notes_expiration','Expiration date or event','text'],
  ['sud_notes_revocation_ack','I understand the right to revoke in writing subject to lawful exceptions','select',false,['Yes']],
  ['sud_notes_signature','Separate electronic signature','text'],['sud_notes_signature_date','Date signed','date'],
  ['sud_notes_representative_capacity','If representative signs, describe authority','text']
 ]},
 {title:'Separate authorization for psychotherapy notes',description:'Optional and separate from the general release above. Psychotherapy notes receive special protection and are not included in the general release-of-information section.',fields:[
  ['psych_notes_authorize','Do you authorize disclosure of psychotherapy notes?','select',false,['No','Yes']],['psych_notes_discloser','Person or organization authorized to disclose psychotherapy notes (if Yes)','text'],
  ['psych_notes_recipient','If yes, person / organization authorized to receive psychotherapy notes','text'],['psych_notes_scope','Specific psychotherapy notes / date range to disclose (if Yes)','textarea'],['psych_notes_purpose','Purpose of disclosure','text'],['psych_notes_expiration','Expiration date or event','text'],
  ['psych_notes_revocation_ack','I understand I may revoke this authorization in writing, subject to actions already taken in reliance on it.','select',false,['Yes']],
  ['psych_notes_signature','Electronic signature — type your full legal name','text'],['psych_notes_signature_date','Date signed','date'],['psych_notes_representative_capacity','If representative signs, describe their legal authority','text']
 ]},
 {title:'Patient attestation and consent to submit',description:'Review your answers before submitting. Clinical diagnosis, mental-status examination, medical-necessity determination, and treatment planning are completed separately by the clinician.',fields:[
  ['information_accuracy','I certify that the information I provided is accurate and complete to the best of my knowledge.','select',true,['Yes']],
  ['electronic_signature_consent','I agree that typing my name below constitutes my electronic signature for this intake questionnaire and acknowledgments.','select',true,['Yes']],
  ['patient_signature','Electronic signature — type your full legal name','text',true],['patient_signature_date','Date signed','date',true]
 ]}
];

export const communicationFields=originalIntakeSections[9].fields;
export const communicationFieldKeys=communicationFields.map(field=>field[0]);
export const intakeSections=[originalIntakeSections[0],{...originalIntakeSections[1],fields:[...originalIntakeSections[1].fields,...communicationFields]},...originalIntakeSections.slice(2,9),{...originalIntakeSections[9],title:'Legal forms directory and questionnaire',description:'Answer the questions to see which forms apply. Required practice steps come first, followed by conditional and optional forms.',fields:[[LEGAL_ROUTING_KEY,'Legal forms questionnaire','legal-routing',true] as const]},...[10,11,15,20,12,13,14,16,17,18,19].map((i,index)=>index===10?{...originalIntakeSections[i],fields:[...originalIntakeSections[i].fields,[DSM_INTAKE_VERSION_KEY,'DSM questionnaire version','dsm-version',false] as const]}:originalIntakeSections[i])];
export function intakeSectionsForVersion(version:string){return version===clinicalContextIntakePacketVersion?clinicalContextIntakeSections:version==='2026-11-02-directory-1'?intakeSections:originalIntakeSections;}

// The next clinical-context layout is deliberately staged separately from the
// released legal packet. Never change a submitted packet's question inventory
// in place: its original field order, labels and source receipts must survive.
// Activate this layout only with matching patient save/readback, clinical source
// topology and original-BPS draft-transfer support for a distinct packet version.
export const clinicalContextIntakePacketVersion=CLINICAL_CONTEXT_PACKET_VERSION;
export const clinicalContextIntakeKeys=[
 'family_household','social_supports','education_history','employment_history',
 'military_history','cultural_spiritual_factors','strengths_interests'
] as const;
const clinicalContextKeySet=new Set<string>(clinicalContextIntakeKeys);
export const clinicalContextIntakeFields:readonly IntakeField[]=retiredContextFields
 .filter(([key])=>clinicalContextKeySet.has(key));
// legal_history is intentionally excluded: the separate legal source boundary
// is not a general BPS narrative destination.
export const clinicalContextIntakeSections=intakeSections.map(section=>
 section.title==='Trauma, family, social, educational, and occupational history'
 ? {...section,fields:[...section.fields,...clinicalContextIntakeFields]}
 : section);


export type IntakeAnswers=Record<string,string>;
export type IntakeRecord={completed_pages?:number[];patient_id:string;answers:IntakeAnswers;status:'draft'|'submitted';version:number;updated_at:string;submitted_at:string|null};
export const costFields=['deductible','deductible_met','copay','coinsurance'];
export const intakeKeys=intakeSections.flatMap(section=>section.fields.map(field=>field[0]));
export const requiredIntakeKeys=intakeSections.flatMap(section=>section.fields.filter(field=>field[3]).map(field=>field[0]));

// Explicit staged layout selection leaves the released legal packet and old submissions unchanged.
export function validateIntake(answers:IntakeAnswers,submit:boolean,sections:readonly {fields:readonly IntakeField[]}[]=answers.legal_packet_version===clinicalContextIntakePacketVersion?clinicalContextIntakeSections:intakeSections){
 const dsmError=validateDsmVersion(answers[DSM_INTAKE_VERSION_KEY],answers.date_of_birth);if(dsmError)return dsmError;
 for(const section of sections)for(const f of section.fields){
  const value=answers[f[0]]??'';
  if(f[0]!==TRAUMA_CHECKLIST_KEY&&f[0]!==TREATMENT_HISTORY_KEY&&f[0]!==MEDICATION_ENTRIES_KEY&&f[0]!==MEDICAL_SUBSTANCE_KEY&&value.length>8000)return `${f[1]} is too long.`;
  if(submit&&f[3]&&!(f[0]===LEGAL_ROUTING_KEY&&!isDirectoryLegalPacketVersion(answers.legal_packet_version))&&!value.trim())return `Please complete: ${f[1]}.`;
  // Required clinical narratives may not be replaced with the new UI's
  // 'Not applicable' marker, including when saved through the API directly.
  if(submit&&f[2]==='textarea'&&f[3]&&value.trim().toLowerCase()==='not applicable')return `Please describe: ${f[1]}.`;
 }
 const routingError=validateLegalRouting(answers[LEGAL_ROUTING_KEY]??'',submit&&isDirectoryLegalPacketVersion(answers.legal_packet_version));if(routingError)return routingError;
 const traumaError=validateTraumaHistory(answers[TRAUMA_CHECKLIST_KEY]??'');if(traumaError)return traumaError;
 const signatureDateError=validateLegalDates(answers);if(signatureDateError)return signatureDateError;
 const medicalError=validateMedicalSubstance(answers[MEDICAL_SUBSTANCE_KEY]??'');if(medicalError)return medicalError;
 const medicationError=validateMedications(answers[MEDICATION_ENTRIES_KEY]??'',submit)||validateMedicationAllergies(answers.medication_allergy_status??'',answers.medication_allergy_notes??'');if(medicationError)return medicationError;
 const historyError=validateTreatmentHistory(answers[TREATMENT_HISTORY_KEY]??'',submit);if(historyError)return historyError;
 if(answers.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.email))return 'Enter a valid contact email.';
 if(answers.roi_recipient_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.roi_recipient_email))return 'Enter a valid release recipient email.';
 if(answers.date_of_birth&&answers.date_of_birth>new Date().toISOString().slice(0,10))return 'Date of birth cannot be in the future.';
 for(const k of costFields){const v=answers[k];if(v&&v!=='I don’t know'&&(!/^\d+(\.\d{1,2})?$/.test(v)||Number(v)<0||(k==='coinsurance'&&Number(v)>100)))return k==='coinsurance'?'Coinsurance must be between 0 and 100, or choose I don’t know.':'Enter a non-negative amount, or choose I don’t know.';}
 if(submit){
  const routing=parseLegalRouting(answers[LEGAL_ROUTING_KEY]??'');
  if(isDirectoryLegalPacketVersion(answers.legal_packet_version))for(const [question,decision] of [['telehealth','telehealth_choice'],['electronic','electronic_choice'],['representative','representative_signer']])if(routing?.[question]==='Yes'&&!answers[decision]?.trim())return 'Review the form for your selected '+question+' situation; choose a decision or request office discussion.';
  const signedFor=(choice:string,yes:string,signature:string,date:string,label:string)=>{
   if(answers[choice]!==yes)return null;
   if(!answers[signature]?.trim()||!answers[date]?.trim())return `Please sign and date the ${label} form.`;
   return null;
  };
  for(const error of [
   signedFor('treatment_consent','Yes, I consent to outpatient counseling','treatment_signature','treatment_signature_date','informed treatment consent'),
   signedFor('financial_review','I reviewed this information','financial_signature','financial_signature_date','financial acknowledgment'),
   signedFor('telehealth_choice','Yes, I consent to telehealth','telehealth_signature','telehealth_signature_date','telehealth consent'),
   signedFor('electronic_choice','I agree to electronic intake and portal use','electronic_signature','electronic_signature_date','electronic-services consent'),
   signedFor('npp_received','Yes','npp_signature','npp_signature_date','privacy-notice acknowledgment')
  ])if(error)return error;
  if(answers.representative_signer==='Parent/guardian/authorized representative'){
   for(const k of ['representative_name','representative_authority','representative_signature','representative_signature_date'])
    if(!answers[k]?.trim())return 'Please identify the representative, their legal authority, signature and date.';
  }
 }
 if(submit&&answers.roi_authorize==='Yes'){
  for(const [k,label] of [['roi_discloser','authorized discloser'],['roi_recipient_name','release recipient'],['roi_information_scope','information to be disclosed'],['roi_purpose','purpose of disclosure'],['roi_expiration','authorization expiration'],['roi_revocation_ack','revocation acknowledgment'],['roi_voluntary_ack','authorization acknowledgment'],['roi_signature','release signature'],['roi_signature_date','release signature date']] as const)if(!answers[k]?.trim())return `Please complete the ${label} for the release authorization.`;
 }
 if(submit&&answers.psych_notes_authorize==='Yes'){
  for(const [k,label] of [['psych_notes_discloser','authorized psychotherapy-notes discloser'],['psych_notes_recipient','psychotherapy-notes recipient'],['psych_notes_scope','psychotherapy-notes scope'],['psych_notes_purpose','psychotherapy-notes purpose'],['psych_notes_expiration','psychotherapy-notes expiration'],['psych_notes_revocation_ack','psychotherapy-notes revocation acknowledgment'],['psych_notes_signature','psychotherapy-notes signature'],['psych_notes_signature_date','psychotherapy-notes signature date']] as const)if(!answers[k]?.trim())return `Please complete the ${label}.`;
 }
 if(submit&&answers.part2_authorize==='Yes'){
  for(const [k,label] of [['part2_discloser','Part 2 discloser'],['part2_recipient','Part 2 recipient'],['part2_scope','Part 2 information scope'],['part2_purpose','Part 2 purpose'],['part2_expiration','Part 2 expiration'],['part2_revocation_ack','Part 2 revocation acknowledgment'],['part2_signature','Part 2 signature'],['part2_signature_date','Part 2 signature date']] as const)
   if(!answers[k]?.trim())return `Please complete the ${label}.`;
  if(answers.part2_purpose==='Specific purpose'&&!answers.part2_purpose_details?.trim())return 'Please describe the specific Part 2 purpose.';
 }
 if(submit&&answers.sud_notes_authorize==='Yes'){
  for(const [k,label] of [['sud_notes_discloser','SUD counseling-notes discloser'],['sud_notes_recipient','SUD counseling-notes recipient'],['sud_notes_scope','SUD counseling-notes scope'],['sud_notes_purpose','SUD counseling-notes purpose'],['sud_notes_expiration','SUD counseling-notes expiration'],['sud_notes_revocation_ack','SUD counseling-notes revocation acknowledgment'],['sud_notes_signature','SUD counseling-notes signature'],['sud_notes_signature_date','SUD counseling-notes date']] as const)
   if(!answers[k]?.trim())return `Please complete the ${label}.`;
 }
 if(submit&&['suicidal_thoughts_current','suicidal_plan_current','homicidal_thoughts_current','abuse_neglect_current','weapons_access'].some(key=>answers[key]==='Yes')&&
  (!answers.violence_risk_details?.trim()||answers.violence_risk_details.trim().toLowerCase()==='not applicable'))
  return 'Please describe the current safety concern so the clinician can review it.';
 return null;
}

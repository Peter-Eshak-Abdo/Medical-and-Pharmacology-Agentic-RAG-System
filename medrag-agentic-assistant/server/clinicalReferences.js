// Evidence-based clinical reference documents. Static texts summarise public primary sources that are
// cited in each document's References section; the renal/hepatic guide is compiled verbatim from the
// fetched FDA labels (no paraphrasing of label content).

export const WHO_EML_OVERVIEW = {
  slug: 'who-essential-medicines-overview',
  drugName: 'WHO Essential Medicines',
  category: 'Clinical Reference',
  title: 'WHO Model List of Essential Medicines - Overview',
  subtitle: 'Clinical reference summary compiled from World Health Organization public documents',
  sections: [
    {
      title: 'Purpose of the Essential Medicines List',
      text: 'The WHO Model List of Essential Medicines (EML) identifies the minimum medicine needs for a basic health-care system, listing the most efficacious, safe and cost-effective medicines for priority conditions. Essential medicines are those that satisfy the priority health-care needs of a population; they are intended to be available within functioning health systems at all times, in adequate amounts, in appropriate dosage forms, with assured quality, and at prices individuals and the community can afford.\n\nThe first Model List was published in 1977. It is updated every two years by the WHO Expert Committee on the Selection and Use of Essential Medicines. A separate Model List of Essential Medicines for Children (EMLc) has been published since 2007. More than 150 countries use the Model List as the basis for national essential medicines lists.',
    },
    {
      title: 'Selection Criteria',
      text: 'Medicines are selected with due regard to disease prevalence and public health relevance, evidence of clinical efficacy and safety, and comparative costs and cost-effectiveness. The core list presents the minimum medicine needs; the complementary list presents essential medicines for priority diseases that need specialized diagnostic or monitoring facilities, specialist medical care, or specialist training.\n\nA square box symbol indicates that the listed medicine is a representative of a pharmacological class and that therapeutic alternatives within the class may serve as alternatives, as specified in the list (for example, therapeutic alternatives for statins, proton pump inhibitors, ACE inhibitors and SSRIs).',
    },
    {
      title: 'The 2023 Lists (23rd EML and 9th EMLc)',
      text: 'The 2023 update added 24 medicines to the EML and 15 to the EMLc, bringing the totals to 502 medicines on the EML and 361 on the EMLc. Additions in 2023 included medicines for multiple sclerosis, cancer, infectious diseases and cardiovascular disease, including fixed-dose combination products for cardiovascular disease prevention.',
    },
    {
      title: 'AWaRe Antibiotic Classification',
      text: 'Since 2017 antibiotics on the EML are grouped into three categories - Access, Watch and Reserve (AWaRe) - to support antimicrobial stewardship. Access antibiotics (for example amoxicillin, amoxicillin with clavulanic acid, doxycycline, cefalexin, nitrofurantoin, sulfamethoxazole with trimethoprim and clindamycin) are first- or second-choice treatments for common infections and should be widely available. Watch antibiotics (for example azithromycin, ciprofloxacin and levofloxacin) have higher resistance potential and should be prioritised for stewardship. Reserve antibiotics are last-resort options for multidrug-resistant infections. WHO set a target that at least 60 percent of total antibiotic consumption at country level should be Access antibiotics.',
    },
    {
      title: 'Examples of Listed Medicines Relevant to This Knowledge Base',
      text: 'Pain and inflammation: paracetamol (acetaminophen), ibuprofen, acetylsalicylic acid (aspirin).\nCardiovascular: amlodipine, hydrochlorothiazide, enalapril (ACE inhibitor class representative), losartan, bisoprolol (beta-blocker class representative), furosemide, spironolactone, digoxin, simvastatin (statin class representative).\nDiabetes: metformin, insulin (including long-acting insulin analogues added in 2021), gliclazide (sulfonylurea class representative), empagliflozin (SGLT2 inhibitor class representative, added in 2021).\nAnti-infectives: amoxicillin, amoxicillin + clavulanic acid, azithromycin, ciprofloxacin, doxycycline, cefalexin, sulfamethoxazole + trimethoprim, nitrofurantoin, clindamycin.\nRespiratory: salbutamol (albuterol), budesonide, budesonide + formoterol, tiotropium.\nGastrointestinal: omeprazole (proton pump inhibitor class representative), ondansetron.\nBlood: warfarin, dabigatran (direct oral anticoagulant class representative, added 2019), enoxaparin (heparin), clopidogrel.\nEndocrine and other: levothyroxine, dexamethasone, prednisolone, fluoxetine (SSRI class representative), lamotrigine.\nAlways verify current listing status and therapeutic alternatives at the official WHO eEML database (list.essentialmeds.org).',
    },
  ],
  references: [
    'World Health Organization. WHO Model List of Essential Medicines - 23rd List, 2023. Geneva: WHO; 2023 (WHO/MHP/HPS/EML/2023.02).',
    'World Health Organization. WHO Model List of Essential Medicines for Children - 9th List, 2023. Geneva: WHO; 2023.',
    'World Health Organization. The selection and use of essential medicines 2023: Executive summary of the report of the 24th WHO Expert Committee. Geneva: WHO; 2023.',
    'World Health Organization. The WHO AWaRe (Access, Watch, Reserve) antibiotic book. Geneva: WHO; 2022.',
    'WHO Electronic Essential Medicines List (eEML): https://list.essentialmeds.org',
  ],
};

export const HYPERTENSION_SUMMARY = {
  slug: 'hypertension-clinical-summary',
  drugName: 'Hypertension Guideline',
  category: 'Clinical Reference',
  title: 'Hypertension - Clinical Summary Guide',
  subtitle: 'Summary of the 2017 ACC/AHA guideline and the 2021 WHO guideline for pharmacological treatment of hypertension in adults',
  sections: [
    {
      title: 'Blood Pressure Categories (2017 ACC/AHA)',
      text: 'Normal: systolic BP below 120 mm Hg and diastolic BP below 80 mm Hg.\nElevated: systolic BP 120-129 mm Hg and diastolic BP below 80 mm Hg.\nStage 1 hypertension: systolic BP 130-139 mm Hg or diastolic BP 80-89 mm Hg.\nStage 2 hypertension: systolic BP of at least 140 mm Hg or diastolic BP of at least 90 mm Hg.\nBlood pressure should be classified on the average of two or more careful readings obtained on two or more occasions; out-of-office measurement (ambulatory or home BP monitoring) is recommended to confirm the diagnosis and to detect white-coat and masked hypertension.',
    },
    {
      title: 'When to Start Drug Treatment',
      text: 'WHO 2021: pharmacological treatment is recommended for individuals with a confirmed diagnosis of hypertension and systolic BP of 140 mm Hg or higher or diastolic BP of 90 mm Hg or higher; and for individuals with existing cardiovascular disease and systolic BP of 130-139 mm Hg.\nACC/AHA 2017: antihypertensive medication is recommended for stage 1 hypertension in patients with clinical cardiovascular disease or an estimated 10-year atherosclerotic cardiovascular disease (ASCVD) risk of 10 percent or higher, and for all adults with stage 2 hypertension. Lifestyle modification (weight loss, DASH-type diet, sodium reduction, potassium enrichment, physical activity, alcohol moderation) is recommended for all patients with elevated BP or hypertension.',
    },
    {
      title: 'First-Line Drug Classes',
      text: 'Both guidelines recommend initiating treatment with one of three classes: thiazide or thiazide-like diuretics (for example hydrochlorothiazide, chlorthalidone, indapamide), angiotensin-converting enzyme (ACE) inhibitors or angiotensin II receptor blockers (ARBs) (for example lisinopril, losartan, valsartan), or long-acting dihydropyridine calcium channel blockers (for example amlodipine).\nWHO 2021 suggests combination therapy, preferably as a single-pill combination, to improve adherence and persistence. ACC/AHA 2017 recommends initiation with two first-line agents of different classes for stage 2 hypertension when average BP is more than 20/10 mm Hg above target. ACE inhibitors and ARBs should not be used in combination, and both are contraindicated in pregnancy.',
    },
    {
      title: 'Treatment Targets and Follow-up',
      text: 'WHO 2021: a target BP below 140/90 mm Hg is recommended for all patients with hypertension without comorbidities; a target systolic BP below 130 mm Hg is suggested for patients with known cardiovascular disease, and for high-risk patients with diabetes or chronic kidney disease. Monthly follow-up is suggested after starting or changing medication until patients reach target, then every 3-6 months.\nACC/AHA 2017: a target below 130/80 mm Hg is recommended for adults with confirmed hypertension and known cardiovascular disease or 10-year ASCVD risk of 10 percent or higher, and is reasonable for lower-risk adults.',
    },
    {
      title: 'Safety Monitoring Points',
      text: 'Check serum potassium and creatinine/eGFR before and after starting ACE inhibitors, ARBs, mineralocorticoid antagonists (spironolactone) or diuretics. Thiazides can cause hypokalaemia, hyponatraemia and hyperuricaemia; ACE inhibitors can cause cough and angioedema; dihydropyridine calcium channel blockers can cause peripheral oedema. Refer to each drug label in this knowledge base for exact contraindications and dose adjustments.',
    },
  ],
  references: [
    'Whelton PK, Carey RM, Aronow WS, et al. 2017 ACC/AHA/AAPA/ABC/ACPM/AGS/APhA/ASH/ASPC/NMA/PCNA Guideline for the Prevention, Detection, Evaluation, and Management of High Blood Pressure in Adults. Hypertension. 2018;71:e13-e115.',
    'World Health Organization. Guideline for the pharmacological treatment of hypertension in adults. Geneva: WHO; 2021.',
  ],
};

export const T2D_SUMMARY = {
  slug: 'type2-diabetes-clinical-summary',
  drugName: 'Type 2 Diabetes Guideline',
  category: 'Clinical Reference',
  title: 'Type 2 Diabetes - Clinical Summary Guide',
  subtitle: 'Summary of the American Diabetes Association Standards of Care in Diabetes and FDA metformin renal-function labeling',
  sections: [
    {
      title: 'Diagnostic Criteria',
      text: 'Diabetes is diagnosed by any of: HbA1c of 6.5 percent (48 mmol/mol) or higher; fasting plasma glucose of 126 mg/dL (7.0 mmol/L) or higher (fasting defined as no caloric intake for at least 8 hours); 2-hour plasma glucose of 200 mg/dL (11.1 mmol/L) or higher during a 75-g oral glucose tolerance test; or, in a patient with classic symptoms of hyperglycaemia or hyperglycaemic crisis, a random plasma glucose of 200 mg/dL (11.1 mmol/L) or higher. In the absence of unequivocal hyperglycaemia, diagnosis requires two abnormal results from the same sample or in two separate samples.\nPrediabetes: HbA1c 5.7-6.4 percent (39-47 mmol/mol), fasting plasma glucose 100-125 mg/dL (impaired fasting glucose), or 2-hour OGTT glucose 140-199 mg/dL (impaired glucose tolerance).',
    },
    {
      title: 'Glycaemic Targets',
      text: 'An HbA1c goal below 7 percent (53 mmol/mol) without significant hypoglycaemia is appropriate for many nonpregnant adults. Less stringent goals (for example below 8 percent) may be appropriate for patients with limited life expectancy or where the harms of treatment are greater than the benefits; more stringent goals may be appropriate if achievable safely. For continuous glucose monitoring, a time in range (70-180 mg/dL) above 70 percent with time below 70 mg/dL under 4 percent is recommended for most adults.\nHypoglycaemia classification: level 1 glucose below 70 mg/dL (3.9 mmol/L) and at or above 54 mg/dL; level 2 glucose below 54 mg/dL (3.0 mmol/L); level 3 a severe event with altered mental and/or physical status requiring assistance.',
    },
    {
      title: 'Pharmacological Approach',
      text: 'Treatment choice is person-centred and considers cardiovascular and renal comorbidities, hypoglycaemia risk, weight effects, cost and patient preferences. Metformin remains an effective, low-cost first-line glucose-lowering option for most adults with type 2 diabetes, together with lifestyle modification.\nIn adults with type 2 diabetes and established atherosclerotic cardiovascular disease or high cardiovascular risk, a GLP-1 receptor agonist and/or an SGLT2 inhibitor with demonstrated cardiovascular benefit is recommended to reduce cardiovascular risk, independent of HbA1c and of metformin use.\nIn adults with type 2 diabetes and heart failure, an SGLT2 inhibitor is recommended. In adults with type 2 diabetes and chronic kidney disease (for example eGFR 20-60 mL/min/1.73 m2 and/or albuminuria), an SGLT2 inhibitor is recommended to reduce CKD progression and cardiovascular events; a GLP-1 receptor agonist with proven benefit is recommended for cardiovascular risk reduction when needed.\nInsulin is indicated when there is evidence of ongoing catabolism (weight loss), symptoms of hyperglycaemia, or very high HbA1c (above 10 percent) or glucose (300 mg/dL or higher). When injectable therapy is needed, a GLP-1 receptor agonist is preferred to insulin for many patients.',
    },
    {
      title: 'Metformin and Kidney Function (FDA)',
      text: 'In April 2016 the FDA revised metformin labeling to base renal eligibility on estimated glomerular filtration rate (eGFR) rather than serum creatinine: obtain eGFR before starting metformin and at least annually; metformin is contraindicated in patients with an eGFR below 30 mL/min/1.73 m2; starting metformin in patients with an eGFR between 30 and 45 mL/min/1.73 m2 is not recommended; in patients whose eGFR later falls below 45 mL/min/1.73 m2, assess the benefits and risks of continuing treatment; discontinue metformin if eGFR falls below 30 mL/min/1.73 m2. Metformin should be stopped at the time of or before an iodinated contrast imaging procedure in patients with eGFR between 30 and 60 mL/min/1.73 m2, a history of liver disease, alcoholism or heart failure, or those receiving intra-arterial contrast; re-evaluate eGFR 48 hours after the procedure and restart if renal function is stable.',
    },
  ],
  references: [
    'American Diabetes Association Professional Practice Committee. Standards of Care in Diabetes-2025. Diabetes Care. 2025;48(Suppl 1).',
    'U.S. Food and Drug Administration. FDA Drug Safety Communication: FDA revises warnings regarding use of the diabetes medicine metformin in certain patients with reduced kidney function. April 8, 2016.',
  ],
};

const RENAL_HEPATIC_RE = /\b(renal|kidney|hepatic|liver|creatinine clearance|CrCl|eGFR|GFR|dialysis|hemodialysis|Child-Pugh|cirrhosis)\b/i;
const SOURCE_SECTION_KEYS = [
  'use_in_specific_populations',
  'dosage_and_administration',
  'contraindications',
  'warnings_and_cautions',
  'warnings',
  'precautions',
  'clinical_pharmacology',
];

export function splitSentences(text) {
  return String(text)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.;])\s+(?=[A-Z(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 700);
}

/** Extract verbatim renal/hepatic-relevant sentences from a monograph's label sections. */
export function extractRenalHepaticStatements(monograph, maxSentences = 8) {
  const out = [];
  const seen = new Set();
  for (const key of SOURCE_SECTION_KEYS) {
    const section = monograph.sections.find((s) => s.key === key);
    if (!section) continue;
    for (const sentence of splitSentences(section.text)) {
      if (!RENAL_HEPATIC_RE.test(sentence)) continue;
      const norm = sentence.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      out.push({ section: section.title, sentence });
      if (out.length >= maxSentences) return out;
    }
  }
  return out;
}

/** Compile the Renal & Hepatic Dosing Safety Guide from real fetched monographs. */
export function compileRenalHepaticGuide(monographs, generatedAt = new Date().toISOString()) {
  const sections = [
    {
      title: 'Purpose and Method',
      text: `This guide collects, verbatim, the statements about renal and hepatic impairment from the current FDA drug labels of ${monographs.length} medications in this knowledge base (retrieved from the openFDA Drug Label API; compiled ${generatedAt}). Sentences were selected automatically when they mention renal or hepatic function, creatinine clearance, eGFR, dialysis or Child-Pugh class, from the sections Use in Specific Populations, Dosage and Administration, Contraindications, Warnings and Precautions, Precautions and Clinical Pharmacology. No label text has been reworded. Always consult the full label for complete dosing tables.`,
    },
    {
      title: 'General Principles of Renal and Hepatic Dose Adjustment',
      text: 'Kidney function for drug dosing is commonly estimated with the Cockcroft-Gault creatinine clearance: CrCl (mL/min) = [(140 - age in years) x body weight in kg] / (72 x serum creatinine in mg/dL), multiplied by 0.85 for females. Many current FDA labels express renal thresholds as eGFR in mL/min/1.73 m2 instead. Hepatic impairment is usually graded with the Child-Pugh classification: class A (5-6 points, mild), class B (7-9 points, moderate) and class C (10-15 points, severe). FDA guidance for industry on pharmacokinetics in patients with impaired renal function (2020 draft revision) and impaired hepatic function (2003) describe how these label recommendations are derived.',
    },
  ];
  for (const m of [...monographs].sort((a, b) => a.drugName.localeCompare(b.drugName))) {
    const statements = extractRenalHepaticStatements(m);
    if (statements.length === 0) continue;
    const text = statements.map((s) => `- [${s.section}] ${s.sentence}`).join('\n') +
      `\nSource: FDA label for ${m.genericName} (SPL set_id ${m.provenance.setId}, effective ${m.provenance.effectiveTime}).`;
    sections.push({ title: `${m.drugName} (${m.category})`, text });
  }
  return {
    slug: 'renal-hepatic-dosing-safety-guide',
    drugName: 'Renal & Hepatic Dosing',
    category: 'Clinical Reference',
    title: 'Renal & Hepatic Dosing Safety Guide',
    subtitle: 'Verbatim renal and hepatic impairment statements compiled from current FDA drug labels (openFDA)',
    sections,
    references: [
      'U.S. Food and Drug Administration. Structured Product Labeling via openFDA Drug Label API: https://api.fda.gov/drug/label.json',
      'Cockcroft DW, Gault MH. Prediction of creatinine clearance from serum creatinine. Nephron. 1976;16(1):31-41.',
      'Pugh RN, Murray-Lyon IM, Dawson JL, Pietroni MC, Williams R. Transection of the oesophagus for bleeding oesophageal varices. Br J Surg. 1973;60(8):646-649.',
      'U.S. FDA. Guidance for Industry: Pharmacokinetics in Patients with Impaired Hepatic Function - Study Design, Data Analysis, and Impact on Dosing and Labeling. 2003.',
    ],
  };
}

export const STATIC_REFERENCES = Object.freeze([WHO_EML_OVERVIEW, HYPERTENSION_SUMMARY, T2D_SUMMARY]);

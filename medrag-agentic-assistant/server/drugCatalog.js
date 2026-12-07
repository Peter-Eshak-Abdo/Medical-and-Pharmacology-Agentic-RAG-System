// Catalogue of real, widely prescribed medications fetched from the openFDA Drug Label API.
// `terms` = ingredient words that must all appear in openfda.generic_name (lower-case).

export const CATEGORIES = Object.freeze([
  'Cardiovascular',
  'Antidiabetic',
  'Antibiotic',
  'Analgesic/NSAID',
  'Respiratory',
  'CNS',
  'GI',
  'Anticoagulant/Antiplatelet',
  'Endocrine',
  'Clinical Reference',
  'Uncategorized',
]);

const entries = [
  // Cardiovascular
  ['Lisinopril', ['lisinopril'], 'Cardiovascular'],
  ['Amlodipine', ['amlodipine'], 'Cardiovascular'],
  ['Atorvastatin', ['atorvastatin'], 'Cardiovascular'],
  ['Losartan', ['losartan'], 'Cardiovascular'],
  ['Metoprolol', ['metoprolol'], 'Cardiovascular'],
  ['Hydrochlorothiazide', ['hydrochlorothiazide'], 'Cardiovascular'],
  ['Furosemide', ['furosemide'], 'Cardiovascular'],
  ['Rosuvastatin', ['rosuvastatin'], 'Cardiovascular'],
  ['Simvastatin', ['simvastatin'], 'Cardiovascular'],
  ['Carvedilol', ['carvedilol'], 'Cardiovascular'],
  ['Spironolactone', ['spironolactone'], 'Cardiovascular'],
  ['Digoxin', ['digoxin'], 'Cardiovascular'],
  ['Valsartan', ['valsartan'], 'Cardiovascular'],
  ['Diltiazem', ['diltiazem'], 'Cardiovascular'],
  // Antidiabetic
  ['Metformin', ['metformin'], 'Antidiabetic'],
  ['Insulin Glargine', ['insulin glargine'], 'Antidiabetic'],
  ['Insulin Lispro', ['insulin lispro'], 'Antidiabetic'],
  ['Glipizide', ['glipizide'], 'Antidiabetic'],
  ['Sitagliptin', ['sitagliptin'], 'Antidiabetic'],
  ['Empagliflozin', ['empagliflozin'], 'Antidiabetic'],
  ['Pioglitazone', ['pioglitazone'], 'Antidiabetic'],
  ['Semaglutide', ['semaglutide'], 'Antidiabetic'],
  // Antibiotic
  ['Amoxicillin', ['amoxicillin'], 'Antibiotic'],
  ['Amoxicillin and Clavulanate', ['amoxicillin', 'clavulanate'], 'Antibiotic'],
  ['Azithromycin', ['azithromycin'], 'Antibiotic'],
  ['Ciprofloxacin', ['ciprofloxacin'], 'Antibiotic'],
  ['Levofloxacin', ['levofloxacin'], 'Antibiotic'],
  ['Doxycycline', ['doxycycline'], 'Antibiotic'],
  ['Cephalexin', ['cephalexin'], 'Antibiotic'],
  ['Sulfamethoxazole and Trimethoprim', ['sulfamethoxazole', 'trimethoprim'], 'Antibiotic'],
  ['Nitrofurantoin', ['nitrofurantoin'], 'Antibiotic'],
  ['Clindamycin', ['clindamycin'], 'Antibiotic'],
  // Analgesic / NSAID
  ['Ibuprofen', ['ibuprofen'], 'Analgesic/NSAID'],
  ['Acetaminophen', ['acetaminophen'], 'Analgesic/NSAID'],
  ['Naproxen', ['naproxen'], 'Analgesic/NSAID'],
  ['Celecoxib', ['celecoxib'], 'Analgesic/NSAID'],
  ['Diclofenac', ['diclofenac'], 'Analgesic/NSAID'],
  ['Meloxicam', ['meloxicam'], 'Analgesic/NSAID'],
  ['Tramadol', ['tramadol'], 'Analgesic/NSAID'],
  // Respiratory
  ['Albuterol', ['albuterol'], 'Respiratory'],
  ['Montelukast', ['montelukast'], 'Respiratory'],
  ['Fluticasone', ['fluticasone'], 'Respiratory'],
  ['Budesonide and Formoterol', ['budesonide', 'formoterol'], 'Respiratory'],
  ['Tiotropium', ['tiotropium'], 'Respiratory'],
  ['Cetirizine', ['cetirizine'], 'Respiratory'],
  // CNS
  ['Sertraline', ['sertraline'], 'CNS'],
  ['Escitalopram', ['escitalopram'], 'CNS'],
  ['Fluoxetine', ['fluoxetine'], 'CNS'],
  ['Bupropion', ['bupropion'], 'CNS'],
  ['Trazodone', ['trazodone'], 'CNS'],
  ['Quetiapine', ['quetiapine'], 'CNS'],
  ['Alprazolam', ['alprazolam'], 'CNS'],
  ['Gabapentin', ['gabapentin'], 'CNS'],
  ['Levetiracetam', ['levetiracetam'], 'CNS'],
  ['Lamotrigine', ['lamotrigine'], 'CNS'],
  // GI
  ['Omeprazole', ['omeprazole'], 'GI'],
  ['Esomeprazole', ['esomeprazole'], 'GI'],
  ['Pantoprazole', ['pantoprazole'], 'GI'],
  ['Famotidine', ['famotidine'], 'GI'],
  ['Ondansetron', ['ondansetron'], 'GI'],
  // Anticoagulant / Antiplatelet
  ['Warfarin', ['warfarin'], 'Anticoagulant/Antiplatelet'],
  ['Apixaban', ['apixaban'], 'Anticoagulant/Antiplatelet'],
  ['Rivaroxaban', ['rivaroxaban'], 'Anticoagulant/Antiplatelet'],
  ['Dabigatran', ['dabigatran'], 'Anticoagulant/Antiplatelet'],
  ['Enoxaparin', ['enoxaparin'], 'Anticoagulant/Antiplatelet'],
  ['Clopidogrel', ['clopidogrel'], 'Anticoagulant/Antiplatelet'],
  ['Aspirin', ['aspirin'], 'Anticoagulant/Antiplatelet'],
  // Endocrine
  ['Levothyroxine', ['levothyroxine'], 'Endocrine'],
  ['Methimazole', ['methimazole'], 'Endocrine'],
  ['Prednisone', ['prednisone'], 'Endocrine'],
  ['Dexamethasone', ['dexamethasone'], 'Endocrine'],
  ['Alendronate', ['alendronate'], 'Endocrine'],
];

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, ' ')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
}

export const DRUG_CATALOG = Object.freeze(
  entries.map(([name, terms, category]) => Object.freeze({ name, slug: slugify(name), terms: Object.freeze(terms), category })),
);

export function findCatalogEntry(drugName) {
  const key = slugify(drugName);
  return DRUG_CATALOG.find((d) => d.slug === key || d.terms.join('-') === key) ?? null;
}

import {isScalar, isSeq, parseDocument} from 'yaml';

export const nameGovernancePath = '_vault/Name Metadata.md';
const declarations = {
  nameStatuses: 'linterNameStatuses',
  openNameStatuses: 'linterOpenNameStatuses',
  commonNamedSubjectTags: 'linterCommonNamedSubjectTags',
  pronunciationPlaceholders: 'linterPronunciationPlaceholders',
  pronunciationPlaceholderPrefixes: 'linterPronunciationPlaceholderPrefixes',
};

// Mirror the validator's declaration and list grammar. Parse values in their
// authored order, including spellings whose capitalization carries meaning.
export function parseNameGovernance(source) {
  const governance = {};
  for (const [key,field] of Object.entries(declarations)) {
    const lines = [...source.matchAll(new RegExp('^'+field+'::[ \\t]*(.*)$','gm'))];
    if (lines.length !== 1)
      throw new Error(nameGovernancePath+' must contain exactly one '+field+':: declaration.');
    const doc = parseDocument('['+lines[0][1].trim()+']',{version:'1.1'});
    const items = isSeq(doc.contents) ? doc.contents.items : [];
    if (doc.errors.length || doc.warnings.length || !items.length ||
        items.some(item=>!isScalar(item) || typeof item.value !== 'string' || !item.value || item.value !== item.value.trim())) {
      throw new Error('Fix '+field+':: in '+nameGovernancePath+' to contain a nonempty comma-separated list of strings.');
    }
    const values = items.map(item=>item.value);
    if (values.length !== new Set(values).size)
      throw new Error('Remove duplicate values from '+field+':: in '+nameGovernancePath+'.');
    governance[key] = Object.freeze(values);
  }
  if (governance.openNameStatuses.some(status=>!governance.nameStatuses.includes(status)))
    throw new Error('Every linterOpenNameStatuses:: value must appear in linterNameStatuses:: in '+nameGovernancePath+'.');
  return Object.freeze(governance);
}

export function isPlaceholderPronunciation(value, governance) {
  const pronunciation = String(value ?? '').trim().toLowerCase();
  return governance.pronunciationPlaceholders.includes(pronunciation) ||
    governance.pronunciationPlaceholderPrefixes.some(prefix=>pronunciation.startsWith(prefix));
}

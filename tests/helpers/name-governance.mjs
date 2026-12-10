// Independent synthetic vault declarations. Tests may change a declaration to
// exercise the editor's response to revised vocabulary.
export const nameGovernance = {
  nameStatuses: ['documented','inferred','proposed','disputed','unresolved'],
  openNameStatuses: ['proposed','disputed','unresolved'],
  commonNamedSubjectTags: ['ancestry','creature','event','group','object','person','place','power'],
  pronunciationPlaceholders: ['obvious','title','meta'],
  pronunciationPlaceholderPrefixes: ['inherited from'],
};

export const nameGovernanceSource = Object.entries(nameGovernance)
  .map(([key,values])=>'linter'+key[0].toUpperCase()+key.slice(1)+':: '+values.map(value=>JSON.stringify(value)).join(', '))
  .join('\n')+'\n';

// The field order and wallet casing are part of the portable proof format.
export const fields=['version','chainId','registry','student','issuer','category','title','organization','description','salt'];
export function canonical(proof) {
  if (!proof || Object.keys(proof).length!==fields.length || !fields.every(k=>typeof proof[k]==='string')) throw Error('Invalid CredChain proof format.');
  if(proof.version!=='1' || !/^0x[0-9a-f]{64}$/.test(proof.salt)) throw Error('Unsupported or incomplete proof.');
  for(const key of ['registry','student','issuer']) if(!/^0x[0-9a-f]{40}$/.test(proof[key])) throw Error('Invalid wallet in proof.');
  if(!['Course','Internship','Certification'].includes(proof.category) || !proof.title.trim() || !proof.organization.trim() || proof.title.length>180 || proof.organization.length>180 || proof.description.length>2000) throw Error('Invalid credential details.');
  return JSON.stringify(fields.map(k=>proof[k]));
}

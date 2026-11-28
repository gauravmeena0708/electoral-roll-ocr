// Readable search spellings, not verified English names or identity corrections.
const common = {
  'राम': 'Ram', 'रामजी': 'Ramji', 'श्याम': 'Shyam', 'मोहन': 'Mohan', 'सोहन': 'Sohan', 'लाल': 'Lal', 'चंद': 'Chand', 'चन्द': 'Chand',
  'कुमार': 'Kumar', 'कुमारी': 'Kumari', 'देवी': 'Devi', 'बाई': 'Bai', 'सिंह': 'Singh', 'मीना': 'Meena', 'मीणा': 'Meena',
  'शर्मा': 'Sharma', 'प्रसाद': 'Prasad', 'प्रकाश': 'Prakash', 'नारायण': 'Narayan', 'दयाल': 'Dayal', 'किशोर': 'Kishore',
  'महेश': 'Mahesh', 'नरेश': 'Naresh', 'सुरेश': 'Suresh', 'रमेश': 'Ramesh', 'गणेश': 'Ganesh', 'दिनेश': 'Dinesh',
  'गोपाल': 'Gopal', 'गोविंद': 'Govind', 'शिव': 'Shiv', 'हरि': 'Hari', 'गंगा': 'Ganga', 'राज': 'Raj', 'राजू': 'Raju',
  'लक्ष्मी': 'Lakshmi', 'लक्ष्मण': 'Lakshman', 'विष्णु': 'Vishnu', 'कृष्ण': 'Krishna', 'अर्जुन': 'Arjun',
  'कमला': 'Kamla', 'विमला': 'Vimla', 'उर्मिला': 'Urmila', 'सुनीता': 'Sunita', 'अनिता': 'Anita', 'गीता': 'Geeta',
  'सीता': 'Seeta', 'रीना': 'Reena', 'पूजा': 'Pooja', 'आशा': 'Asha', 'ममता': 'Mamta',
  'मनीषा': 'Manisha', 'योगेश': 'Yogesh', 'विजय': 'Vijay', 'अजय': 'Ajay', 'संजय': 'Sanjay', 'विनोद': 'Vinod',
  'दीपक': 'Deepak', 'पवन': 'Pawan', 'गौरव': 'Gaurav', 'अनिल': 'Anil', 'सुनील': 'Sunil', 'अविनाश': 'Avinash',
  'जगदीश': 'Jagdish', 'कैलाश': 'Kailash', 'शंकर': 'Shankar', 'अशोक': 'Ashok', 'राकेश': 'Rakesh', 'मुकेश': 'Mukesh',
};
const vowels = { 'अ':'a', 'आ':'aa', 'इ':'i', 'ई':'ee', 'उ':'u', 'ऊ':'oo', 'ऋ':'ri', 'ए':'e', 'ऐ':'ai', 'ओ':'o', 'औ':'au' };
const matras = { 'ा':'a', 'ि':'i', 'ी':'ee', 'ु':'u', 'ू':'oo', 'ृ':'ri', 'े':'e', 'ै':'ai', 'ो':'o', 'ौ':'au' };
const consonants = { 'क':'k', 'ख':'kh', 'ग':'g', 'घ':'gh', 'ङ':'ng', 'च':'ch', 'छ':'chh', 'ज':'j', 'झ':'jh', 'ञ':'ny',
  'ट':'t', 'ठ':'th', 'ड':'d', 'ढ':'dh', 'ण':'n', 'त':'t', 'थ':'th', 'द':'d', 'ध':'dh', 'न':'n', 'प':'p', 'फ':'ph', 'ब':'b',
  'भ':'bh', 'म':'m', 'य':'y', 'र':'r', 'ल':'l', 'व':'v', 'श':'sh', 'ष':'sh', 'स':'s', 'ह':'h', 'क़':'q', 'ख़':'kh', 'ग़':'gh', 'ज़':'z', 'फ़':'f', 'ड़':'d', 'ढ़':'dh' };
Object.assign(consonants, { '\ue001':'gy', '\ue002':'ksh', '\ue003':'shr' });
const suffixes = ['कुमारी','नारायण','प्रकाश','प्रसाद','कुमार','किशोर','मोहन','गोपाल','दयाल','सिंह','मीना','मीणा','देवी','चन्द','चंद','लाल','राम','बाई'];
const normalizeHindi = value => String(value || '').normalize('NFC').replace(/[\u200b-\u200d\ufeff़]/g, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');

function word(value) {
  if (common[value]) return common[value];
  for (const suffix of suffixes) if (value.endsWith(suffix) && value.slice(0, -suffix.length).replace(/[\u093e-\u094d]/g, '').length >= 2)
    return `${word(value.slice(0, -suffix.length))} ${word(suffix)}`;
  let output = '';
  const letters = [...value.replace(/ज्ञ/g,'\ue001').replace(/क्ष/g,'\ue002').replace(/श्र/g,'\ue003')];
  for (let i = 0; i < letters.length; i++) {
    const c = letters[i], next = letters[i + 1];
    if (consonants[c]) {
      output += consonants[c];
      if (next === '्') i++;
      else if (matras[next]) { output += matras[next]; i++; }
      else if (i < letters.length - 1 && (consonants[next] || next === 'ं' || next === 'ँ')) output += 'a';
    } else output += vowels[c] || matras[c] || ({ 'ं':'n', 'ँ':'n', 'ः':'h', '्':'', '़':'' })[c] || c;
  }
  return output.charAt(0).toUpperCase() + output.slice(1);
}

function toEnglish(value) {
  return String(value || '').normalize('NFC').replace(/[\u200b-\u200d\ufeff]/g, '')
    .split(/\s+/).map(token => word(token)).join(' ').trim();
}

function alternatives(value) {
  const primary = toEnglish(value);
  if (!primary) return [];
  const forms = new Set([primary, primary.replace(/\s+/g, '')]);
  const rules = [[/ee/gi,'i'], [/oo/gi,'u'], [/aa/gi,'a'], [/v/gi,'w'], [/w/gi,'v'], [/sh/gi,'s'], [/Laksh/gi,'Lax'], [/ph/gi,'f']];
  for (const [pattern, replacement] of rules) for (const original of [primary, primary.replace(/ee/gi,'i').replace(/oo/gi,'u').replace(/aa/gi,'a')]) {
    const next = original.replace(pattern, replacement).replace(/(^|\s)(\S)/g,(_,space,first)=>space+first.toUpperCase());
    forms.add(next); forms.add(next.replace(/\s+/g,''));
  }
  for (const [from,to] of [['Kamla','Kamala'],['Vimla','Vimala'],['Mamta','Mamata'],['Urmila','Oormila'],['Lakshmi','Laxmi'],['Lakshman','Laxman']]) {
    const variant = primary.replace(new RegExp(`\\b${from}\\b`,'gi'),to);
    forms.add(variant); forms.add(variant.replace(/\s+/g,''));
  }
  return [...forms].slice(0, 24);
}

// This key is used only with same-house evidence, never with Latin search aliases.
function variantKey(value) {
  return normalizeHindi(value).replace(/(?:मीना|मीणा|शर्मा|सिंह)$/u, '')
    .replace(/ि/g,'ी').replace(/ु/g,'ू').replace(/ँ/g,'ं');
}
function suffixKey(value) {
  const key = variantKey(value), shorter = key.replace(/(?:चंद|चन्द|लाल|क[ुू]मार[िी]?)$/u,'');
  return shorter.length >= 3 ? shorter : key;
}
module.exports = { toEnglish, alternatives, normalizeHindi, variantKey, suffixKey };

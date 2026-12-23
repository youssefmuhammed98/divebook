import { interpret, calcCheckDigit, verifyRaw } from '/tmp/harness/tree-v118/js/mrz.mjs';

// Build a TD3 passport MRZ with correct check digits.
function td3({ doc = 'L898902C3', dob = '740812', expiry = '120415', name = 'ERIKSSON<<ANNA<MARIA', nat = 'UTO', iss = 'UTO', sex = 'F' }) {
  const l1 = `P<${iss}${name}`.padEnd(44, '<');
  const docField = doc.padEnd(9, '<');
  const l2 = `${docField}${calcCheckDigit(docField)}${nat}${dob}${calcCheckDigit(dob)}${sex}${expiry}${calcCheckDigit(expiry)}<<<<<<<<<<<<<<<0`;
  const comp = l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 28) + l2.slice(28, 43);
  const fixed = l2.slice(0, 43) + calcCheckDigit(comp);
  return l1 + '\n' + fixed;
}
const show = (label, text) => {
  const r = interpret(text);
  console.log(label, '=>', r ? JSON.stringify({ f: r.fields, all: r.check && r.check.docNumber && r.check.dob && r.check.expiry && r.check.composite, filler: r.docFiller, digits: r.digits }) : 'NULL');
};
show('standard', td3({}));
show('three-part given names', td3({ name: 'MUELLER<<ANNA<MARIA<ELISE' }));
show('one-word name', td3({ name: 'MADONNA' }));
show('no expiry (zeros)', td3({ expiry: '000000' }));
show('no expiry (fillers)', td3({ expiry: '<<<<<<' }));
show('sex X', td3({ sex: 'X' }));
show('doc with filler in middle', td3({ doc: 'A12<4567' }));
show('landscape (one line only)', td3({}).split('\n')[0]);
show('blurred (letters in digits)', td3({}).replace('740812', '74O812'));
show('non-latin name', td3({ name: 'يوسف<<محمد' }));
show('garbage', 'hello world');

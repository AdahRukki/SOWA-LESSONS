import test from 'node:test';
import assert from 'node:assert/strict';
import {previewQuestions} from '../src/questionBank.ts';
const sample={subject:'Biology',year:2020,number:1,text:'Which structure controls the cell?',options:['Nucleus','Cell wall','Vacuole','Cytoplasm'],sourceUrl:'https://example.org/biology',topic:'Cells'};
test('imports valid JSON as drafts',()=>{const p=previewQuestions(JSON.stringify([sample]));assert.equal(p.errors.length,0);assert.equal(p.questions[0].status,'draft');assert.equal(p.questions[0].options[0].label,'A')});
test('rejects missing options and unsafe URLs',()=>{assert.equal(previewQuestions(JSON.stringify([{...sample,options:[]}])).questions.length,0);assert.equal(previewQuestions(JSON.stringify([{...sample,sourceUrl:'javascript:alert(1)'}])).questions.length,0)});
test('deduplicates within batch',()=>{const p=previewQuestions(JSON.stringify([sample,sample]));assert.equal(p.questions.length,1);assert.equal(p.errors.length,1)});
test('reads quoted CSV with commas and newlines',()=>{const p=previewQuestions('subject,year,number,text,A,B,sourceUrl\nBiology,2020,1,"Cell, structure\nquestion",Yes,No,https://example.org');assert.equal(p.errors.length,0);assert.equal(p.questions[0].text,'Cell, structure\nquestion')});


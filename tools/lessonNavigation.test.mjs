import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseTopicHeadings,topicAtPosition,topicOnPage} from '../src/lessonNavigation.ts';
const headings=[{pos:0,level:1,label:'Lesson'},{pos:8,level:2,label:'Cells'},{pos:30,level:3,label:'Parts'},{pos:60,level:2,label:'Tissues'}];
test('prefer H2 topics to lesson title and subheadings',()=>assert.deepEqual(chooseTopicHeadings(headings).map(h=>h.label),['Cells','Tissues']));
test('fallback supports documents without H2 headings',()=>assert.deepEqual(chooseTopicHeadings([headings[2]]),[headings[2]]));
test('select topic by caret position',()=>{const topics=chooseTopicHeadings(headings);assert.equal(topicAtPosition(topics,0),0);assert.equal(topicAtPosition(topics,59),0);assert.equal(topicAtPosition(topics,60),1);assert.equal(topicAtPosition([],2),-1)});
test('page headings and continuation pages',()=>{const topics=[{...headings[1],page:0},{...headings[3],page:2},{pos:80,level:2,label:'Organs',page:2}];assert.equal(topicOnPage(topics,1),0);assert.equal(topicOnPage(topics,2),1);assert.equal(topicOnPage(topics,3),2);assert.equal(topicOnPage([],1),-1)});

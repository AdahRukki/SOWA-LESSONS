import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sheetAt,insideSheet,pageHighlights} from '../src/pageSelection.ts';
const rect=(left,top,right,bottom)=>({left,top,right,bottom});
test('page hit testing includes zoom and gaps',()=>{
 assert.equal(sheetAt(100,100,1000,.75,4),0);
 assert.equal(sheetAt(850,100,1000,.75,4),1);
 assert.equal(sheetAt(1601,100,1000,.75,4),2);
});
test('clamp mouse outside first and last sheet',()=>{
 assert.equal(sheetAt(-300,100,1000,1,4),0);
 assert.equal(sheetAt(99999,100,1000,1,4),3);
});
test('coordinates remain inside the live sheet',()=>{
 assert.deepEqual(insideSheet(-30,500,rect(10,20,210,420)),{left:11,top:419});
});
test('selection rectangles map across columns and clip page gaps',()=>{
 assert.deepEqual(pageHighlights([rect(10,30,40,40),rect(110,30,140,40)],{left:0,top:0},1,100,80,90,2),[
 {page:0,left:10,top:30,width:30,height:10},{page:1,left:10,top:30,width:30,height:10}]);
 assert.deepEqual(pageHighlights([rect(75,0,105,10)],{left:0,top:0},1,100,80,90,2),[
 {page:0,left:75,top:0,width:5,height:10},{page:1,left:0,top:0,width:5,height:10}]);
});
test('selection works with translated active column and fractional zoom',()=>{
 assert.deepEqual(pageHighlights([rect(-40,120,-20,130),rect(10,120,30,130)],{left:-50,top:100},.5,100,80,90,2),[
 {page:0,left:20,top:40,width:40,height:20},{page:1,left:20,top:40,width:40,height:20}]);
});
test('off-page and zero-width rectangles are discarded',()=>{
 assert.deepEqual(pageHighlights([rect(90,0,99,10),rect(10,-30,20,-10),rect(10,10,10,20)],{left:0,top:0},1,100,80,90,1),[]);
});

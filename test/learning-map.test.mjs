import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDemoMap,normalizeMap,removeConcept,safeSourceUrl} from '../lib/learning-map.js';

test('demo map survives JSON backup and restore without losing notes or relationships',()=>{
 const map=makeDemoMap('demo');map.nodes[0].data.note='내가 직접 적은 설명';
 assert.deepEqual(normalizeMap(JSON.parse(JSON.stringify(map))),map);
});
test('rejects broken graph imports before replacing data',()=>{
 const map=makeDemoMap('demo');map.edges[0].target='missing';assert.throws(()=>normalizeMap(map));
 const dup=makeDemoMap('demo');dup.nodes.push(dup.nodes[0]);assert.throws(()=>normalizeMap(dup));
 assert.throws(()=>normalizeMap({version:2,nodes:[],edges:[]}));
});
test('removing a concept removes only its incident connections',()=>{
 const map=makeDemoMap('demo');const next=removeConcept(map,'cathode');
 assert.equal(next.nodes.length,map.nodes.length-1);
 assert.ok(next.edges.every(e=>e.source!=='cathode'&&e.target!=='cathode'));
 assert.ok(next.edges.some(e=>e.id==='e1'));assert.equal(map.nodes.length,8);
});
test('imports cannot inject renderers or script source URLs',()=>{
 const map=makeDemoMap('demo');map.nodes[0].type='evil';map.nodes[0].data.onAdd='javascript';
 const restored=normalizeMap(map);assert.equal(restored.nodes[0].type,'concept');assert.equal(restored.nodes[0].data.onAdd,undefined);
 assert.equal(safeSourceUrl('javascript:alert(1)'),null);assert.equal(safeSourceUrl('data:text/html,test'),null);
 assert.equal(safeSourceUrl('https://example.com/paper'),'https://example.com/paper');
});

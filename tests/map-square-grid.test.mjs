import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveCrop} from '../src/map-core.mjs';
import {SQUARE_GRID,pointToSquare,squareCenter,squareGridLines,parseSquareLocator,parseMapPoint,normalizeMapPoint,
  formatMapPoint,snapMapPoint} from '../src/map-square-grid.mjs';

const origin=SQUARE_GRID.origin;
const fixtures=JSON.parse(readFileSync(new URL('./fixtures/map-square-grid.json',import.meta.url)));

test('native grid, atlas, and fine labels identify the same squares',()=>{
  const cell={x:5440,y:5680,width:40,height:40,row:143,column:137,global:'143.137',atlas:'15.14.26'};
  assert.deepEqual(pointToSquare(origin,[5440,5680]),cell);
  assert.deepEqual(pointToSquare(origin,[5479.9,5719.9]),cell);
  assert.deepEqual(parseSquareLocator('143.137'),cell);
  assert.deepEqual(parseSquareLocator('15.14.26'),cell);
  assert.equal(pointToSquare(origin,[5480,5720]).global,'144.138');
  assert.deepEqual(pointToSquare(origin,[5440,5680],'atlas'),
    {x:5200,y:5600,width:400,height:400,row:15,column:14,global:null,atlas:'15.14'});
  const fine=pointToSquare(origin,[5450,5710],'fine');
  assert.equal(fine.global,'143.137/31');
  assert.equal(fine.atlas,'15.14.26/31');
  assert.deepEqual(parseSquareLocator(fine.global),fine);
  assert.deepEqual(parseSquareLocator(fine.atlas),fine);
  assert.throws(()=>parseSquareLocator('15.14'),/Square locator/);
  assert.equal(SQUARE_GRID.cellPixels*SQUARE_GRID.milesPerPixel,24);
  assert.equal(SQUARE_GRID.finePixels*SQUARE_GRID.milesPerPixel,6);
});

test('square grid lines are offset and clipped without extending beyond native artwork or the viewport',()=>{
  const localOrigin=[-5403,-5674];
  const rect={x:30,y:3,width:20,height:27};
  assert.deepEqual(pointToSquare(localOrigin,[37,6]),
    {x:37,y:6,width:40,height:40,row:143,column:137,global:'143.137',atlas:'15.14.26'});
  assert.deepEqual(squareGridLines(localOrigin,rect),[[[37,3],[37,30]],[[30,6],[50,6]]]);
  assert.deepEqual(squareGridLines(localOrigin,rect,'fine'),
    [[[37,3],[37,30]],[[47,3],[47,30]],[[30,6],[50,6]],[[30,16],[50,16]],[[30,26],[50,26]]]);
  assert.deepEqual(squareGridLines(origin,{x:14398,y:14398,width:4,height:4},'atlas'),
    [[[14400,14398],[14400,14400]],[[14398,14400],[14400,14400]]]);
  assert.deepEqual(squareGridLines(origin,{x:14400,y:0,width:10,height:10}),[]);
});

test('native point keys use integer X,Y coordinates up to the last canvas pixel',()=>{
  assert.deepEqual(parseMapPoint('0,0'),[0,0]);
  assert.deepEqual(parseMapPoint('14399,14399'),[14399,14399]);
  assert.deepEqual(normalizeMapPoint({x:5440,y:5680}),[5440,5680]);
  assert.equal(formatMapPoint([5440,5680]),'5440,5680');
  assert.equal(formatMapPoint(snapMapPoint([14399.99,0.2])),'14399,0');
  assert.throws(()=>parseMapPoint('000.001'),/integer x,y/);
  assert.throws(()=>parseMapPoint('35.75,10'),/integer x,y/);
  assert.throws(()=>formatMapPoint({x:15.5,y:27}),/integer x,y/);
  assert.throws(()=>parseMapPoint('14400,1'),/inside/);
  assert.throws(()=>parseMapPoint('-1,20'),/integer x,y/);
  for(const point of [[14400,0],[0,14400],[-.001,0],[0,-.001],[NaN,1],[1,Infinity]]){
    assert.equal(snapMapPoint(point),null);
    assert.equal(pointToSquare(origin,point),null);
  }
  assert.equal(pointToSquare(origin,[14399,14399],'atlas').atlas,'36.36');
  assert.equal(pointToSquare(origin,[14399,14399],'fine').atlas,'36.36.99/33');
});

test('inclusive square crops agree with the cross-language fixtures',()=>{
  for(const {first,last,pixels:[x,y,right,bottom]} of fixtures.crops){
    assert.deepEqual(resolveCrop({topLeft:first,bottomRight:last}),{x,y,width:right-x,height:bottom-y});
  }
  for(const {first,last,error} of fixtures.invalidCrops){
    assert.throws(()=>resolveCrop({topLeft:first,bottomRight:last}),new RegExp(error));
  }
});

test('square centers agree with the cross-language fixtures and use the cell frame',()=>{
  for(const {locator,point} of fixtures.centers){
    const cell=parseSquareLocator(locator);
    assert.deepEqual(squareCenter(cell),point);
    assert.deepEqual(pointToSquare(origin,point,locator.includes('/')?'fine':'grid'),cell);
  }
  const localCell=pointToSquare([-5207,-5533],[100,200],'atlas');
  assert.deepEqual(squareCenter(localCell),[193,267]);
});

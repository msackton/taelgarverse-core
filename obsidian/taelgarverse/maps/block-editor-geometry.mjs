import {inCrop} from '../../../src/map-core.mjs';
import {MAX_FOCUS_POINTS,validateMapFocus} from '../../../src/map-presentation.mjs';

const distance=([x1,y1],[x2,y2])=>Math.hypot(x1-x2,y1-y2);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const precision=value=>Math.round(value*100)/100;

function projectedPoint(point,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],span=dx*dx+dy*dy;
  const t=span?clamp(((point[0]-a[0])*dx+(point[1]-a[1])*dy)/span,0,1):0;
  return {t,distance:Math.hypot(a[0]+dx*t-point[0],a[1]+dy*t-point[1])};
}

function simplifyLine(points,tolerance){
  const keep=new Set([0,points.length-1]),segments=[[0,points.length-1]];
  while(segments.length){
    const [first,last]=segments.pop();
    let furthest=tolerance,split=-1;
    for(let i=first+1;i<last;i++){
      const {distance}=projectedPoint(points[i],points[first],points[last]);
      if(distance>furthest){furthest=distance;split=i;}
    }
    if(split!==-1){
      keep.add(split);
      segments.push([first,split],[split,last]);
    }
  }
  return points.filter((_,i)=>keep.has(i));
}

function simplifyClosed(points,tolerance){
  let split=1,furthest=0;
  for(let i=1;i<points.length;i++){
    const length=distance(points[i],points[0]);
    if(length>furthest){furthest=length;split=i;}
  }
  return [...simplifyLine(points.slice(0,split+1),tolerance).slice(0,-1),
    ...simplifyLine([...points.slice(split),points[0]],tolerance).slice(0,-1)];
}

function snappedOutline(points){
  const outline=[];
  for(const point of points){
    const next=point.map(precision);
    if(!outline.length || distance(outline.at(-1),next)>0)outline.push(next);
  }
  if(outline.length>1 && distance(outline[0],outline.at(-1))===0)outline.pop();
  return outline;
}

export function previewFocusStroke(points,style,tolerance){
  const outline=snappedOutline(points);
  if(outline.length<3)return undefined;
  try{return validateMapFocus({...style,outline:simplifyClosed(outline,tolerance)});}catch{return undefined;}
}

export function finishFocusStroke(points,style,tolerance){
  const outline=snappedOutline(points);
  const raw={...style,outline};
  // Validate the gesture before simplification can remove a crossing.
  validateMapFocus(raw);
  for(const scale of [1,.5,.25]){
    const candidate={...style,outline:simplifyClosed(outline,tolerance*scale)};
    try{return validateMapFocus(candidate);}catch{/* Keep more of a tight contour. */}
  }
  return raw;
}

export function nearestFocusEdge(outline,point,tolerance){
  let nearest=null;
  for(const [index,a] of outline.entries()){
    const projection=projectedPoint(point,a,outline[(index+1)%outline.length]);
    if(projection.distance<=tolerance && (!nearest || projection.distance<nearest.distance))nearest={...projection,index};
  }
  return nearest;
}

export function nearestFocusPoint(outline,point,tolerance){
  let nearest=null;
  for(const [index,anchor] of outline.entries()){
    const gap=distance(anchor,point);
    if(gap<=tolerance && (!nearest || gap<nearest.distance))nearest={index,distance:gap};
  }
  return nearest;
}

export function deleteFocusPoint(focus,index){
  if(focus.outline.length<=3)throw new Error('A focus outline needs at least three points.');
  return validateMapFocus({...focus,outline:focus.outline.filter((_,i)=>i!==index)});
}

// Add samples through the affected part of a contour, including the exact grab
// point. Even a sparsely authored straight edge can be bent at its midpoint.
export function prepareFocusPull(outline,grab,radius){
  const lengths=outline.map((point,i)=>distance(point,outline[(i+1)%outline.length]));
  let perimeter=0;
  const samples=outline.map((point,i)=>{
    const sample={point,arc:perimeter};
    perimeter+=lengths[i];
    return sample;
  });
  const anchor=samples[grab.index].arc+grab.t*lengths[grab.index];
  radius=Math.min(perimeter*.3,radius);
  const extra=[];
  for(let i=-5;i<=5;i++){
    const arc=(anchor+radius*i/5+perimeter)%perimeter;
    const index=samples.findLastIndex(sample=>sample.arc<=arc);
    const a=outline[index],b=outline[(index+1)%outline.length];
    const t=(arc-samples[index].arc)/lengths[index];
    extra.push({arc,point:a.map((v,axis)=>v+(b[axis]-v)*t)});
  }
  return {
    points:[...samples,...extra].sort((a,b)=>a.arc-b.arc)
      .filter((sample,i,array)=>!i || sample.arc-array[i-1].arc>0.005)
      .map(({point,arc})=>{
        const delta=Math.abs(arc-anchor),fraction=Math.min(1,Math.min(delta,perimeter-delta)/radius);
        return {point,weight:(Math.cos(Math.PI*fraction)+1)/2};
      })
  };
}

export function pullFocusOutline({points},[dx,dy]){
  const outline=[];
  for(const {point,weight} of points){
    const next=weight?[point[0]+dx*weight,point[1]+dy*weight].map(value=>precision(clamp(value,0,100000))):point;
    if(!outline.length || distance(outline.at(-1),next)>0)outline.push(next);
  }
  if(outline.length>1 && distance(outline[0],outline.at(-1))===0)outline.pop();
  return outline.length>MAX_FOCUS_POINTS?simplifyClosed(outline,.25):outline;
}

export function clampToExtent([x,y],extent){
  return [clamp(x,extent.x,extent.x+extent.width),clamp(y,extent.y,extent.y+extent.height)];
}

export function cropHandles({x,y,width,height}){
  return [
    ['nw',[x,y]],['n',[x+width/2,y]],['ne',[x+width,y]],['e',[x+width,y+height/2]],
    ['se',[x+width,y+height]],['s',[x+width/2,y+height]],['sw',[x,y+height]],['w',[x,y+height/2]]
  ];
}

export function cropHit(rect,point,tolerance){
  if(!rect)return null;
  const hits=cropHandles(rect).map(([edge,handle])=>({edge,distance:distance(handle,point)}));
  hits.sort((a,b)=>a.distance-b.distance);
  if(hits[0].distance<=tolerance)return hits[0].edge;
  return inCrop(point,rect)?'move':null;
}

export function dragCrop(kind,rect,start,point,extent){
  const [left,top]=[extent.x,extent.y];
  const [right,bottom]=[left+extent.width,top+extent.height];
  point=clampToExtent(point,extent).map(Math.round);
  if(kind==='draw'){
    start=clampToExtent(start,extent).map(Math.round);
    return {x:Math.min(start[0],point[0]),y:Math.min(start[1],point[1]),
      width:Math.abs(point[0]-start[0]),height:Math.abs(point[1]-start[1])};
  }
  const [dx,dy]=point.map((v,i)=>v-Math.round(start[i]));
  const {x,y,width,height}=rect;
  if(kind==='move')return {x:clamp(x+dx,left,right-width),y:clamp(y+dy,top,bottom-height),width,height};
  let x1=x,y1=y,x2=x+width,y2=y+height;
  if(kind.includes('w'))x1=clamp(x+dx,left,x2-Math.min(1,width));
  if(kind.includes('e'))x2=clamp(x+width+dx,x1+Math.min(1,width),right);
  if(kind.includes('n'))y1=clamp(y+dy,top,y2-Math.min(1,height));
  if(kind.includes('s'))y2=clamp(y+height+dy,y1+Math.min(1,height),bottom);
  return {x:x1,y:y1,width:x2-x1,height:y2-y1};
}

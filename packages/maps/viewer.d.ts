import type * as Leaflet from 'leaflet';
import type {SketchDrawing,SketchCommand,SketchReceipt} from './sketch.js';
export type MapPoint={x:number;y:number};
export type MapPlace={id:string;name:string;href?:string;point?:[number,number];symbol?:'square'|'open-square'|'diagonal-square'|'crossed-square'|'dot'|'triangle'|'gate';labelPoint?:[number,number];labelAngle?:number;labelAtPin?:boolean;importance:'world'|'continent'|'regional'|'realm'|'local'|'detail'};
export type MapToolsOptions={mount?:HTMLElement;scope?:'local'|'shared';editable?:boolean;drawings?:SketchDrawing[];fullscreenTarget?:HTMLElement;pingEnabled?:boolean;onPing?:(point:MapPoint)=>void|Promise<void>;onCommand?:(command:SketchCommand)=>void|SketchReceipt|Promise<void|SketchReceipt>;onError?:(message:string)=>void};
export type MapViewerHandle=(()=>void)&{
  stopTools():void;
  updateTools(value:Pick<MapToolsOptions,'drawings'|'editable'|'pingEnabled'>):void;
  showPing(point:MapPoint):void;
  update(config:Record<string,unknown>):void;
  updateDetails(detailLayers:unknown[]):void;
  updateRegions(regionLayers:unknown[]):void;
  updatePlaces(places:MapPlace[]):void;
  setPreviewLabel(id:string|null):void;
};
export function mountMap(figure:HTMLElement,options?:{allowSketch?:boolean;tools?:MapToolsOptions;latitude?:boolean;openRegionNote?:(note:string)=>void;openPlace?:(id:string)=>void;baseImagePane?:string;decorate?:(context:{L:typeof Leaflet;map:Leaflet.Map;canvas:HTMLElement;config:Record<string,unknown>})=>(()=>void)}):MapViewerHandle;

import { fieldRender, NomosGlobeUniforms, type GlobeFrame } from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type { Camera } from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import { prepareWebGLPrograms } from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

export interface CityStamp {
  x: number; y: number;
  sprite: { canvas: OffscreenCanvas; anchorX: number; anchorY: number; w: number; h: number };
  alpha: number;
}

const vertex = fieldRender.city.vertex;

const fragment = fieldRender.city.fragment;

interface AtlasEntry { page: number; uv: [number,number,number,number] }
interface AtlasPage { texture: WebGLTexture; x: number; y: number; rowHeight: number; rows: number[] }

export class CitySurface {
  private buffer: WebGLBuffer;
  private vao: WebGLVertexArrayObject;
  private uniforms: Record<string, WebGLUniformLocation | null>;
  private pages: AtlasPage[] = [];
  private entries = new WeakMap<OffscreenCanvas, AtlasEntry>();
  private uploadBuf = new Float32Array(2048 * 9);
  private readonly size = 2048;
  uploads = 0;

  static async create() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { depth: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw Error('城市纹理需要 WebGL2');
    const batch = prepareWebGLPrograms(gl);
    const program = batch.link(vertex, fragment);
    await batch.ready();
    return new CitySurface(canvas, gl, program);
  }

  dispose(){this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove();}
  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext,
    private readonly program: WebGLProgram,
  ) {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    this.uniforms = Object.fromEntries(['resolution','pixel','atlas'].map(name => [name, gl.getUniformLocation(program, name)]));
    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const [index, count, offset] of [[0,4,0],[1,4,16],[2,1,32]]) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, count, gl.FLOAT, false, 36, offset);
      gl.vertexAttribDivisor(index, 1);
    }
  }

  private stamp(canvas: OffscreenCanvas) {
    const existing = this.entries.get(canvas);
    if (existing) return existing;
    const { gl, size, pages } = this;
    let page = pages[pages.length-1];
    const w = canvas.width + 2, h = canvas.height + 2;
    if (page && page.x+w>size) {
      page.x=0; page.y+=page.rowHeight; page.rowHeight=0;
    }
    if (!page || page.y+h>size) {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,size,size);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      page = { texture, x:0, y:0, rowHeight:0, rows:[] };
      pages.push(page);
    }
    gl.bindTexture(gl.TEXTURE_2D,page.texture);
    gl.texSubImage2D(gl.TEXTURE_2D,0,page.x+1,page.y+1,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
    const entry: AtlasEntry = { page:pages.length-1, uv:[(page.x+1)/size,(page.y+1)/size,canvas.width/size,canvas.height/size] };
    page.x+=w; page.rowHeight=Math.max(page.rowHeight,h);
    this.entries.set(canvas,entry);
    this.uploads++;
    return entry;
  }

  render(stamps: CityStamp[], camera: Camera, frame: GlobeFrame | null, width: number, height: number, dpr: number, stampScale: number) {
    const gl=this.gl, canvas=this.canvas;
    const w=Math.max(1,Math.round(width*dpr)), h=Math.max(1,Math.round(height*dpr));
    if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
    gl.viewport(0,0,w,h);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.uniforms.atlas,0);
    gl.uniform2f(this.uniforms.resolution,w,h);
    gl.uniform1f(this.uniforms.pixel,(frame?.scale??camera.scale)*width/w);
    NomosGlobeUniforms.bind(gl,this.program,frame);
    for(const page of this.pages)page.rows.length=0;
    const cx=frame?.camMercX??camera.x,cy=frame?.camMercY??camera.y,period=2*Math.PI*6378137;
    for(const {x,y,sprite,alpha} of stamps){
      const entry=this.stamp(sprite.canvas), dx=x-cx;
      this.pages[entry.page].rows.push(dx-Math.round(dx/period)*period-sprite.anchorX*stampScale,
        y-cy+sprite.anchorY*stampScale,sprite.w*stampScale,-sprite.h*stampScale,...entry.uv,alpha);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    for(const page of this.pages){
      if(!page.rows.length)continue;
      const len=page.rows.length;
      if(len>this.uploadBuf.length){
        let cap=this.uploadBuf.length;
        while(cap<len)cap*=2;
        this.uploadBuf=new Float32Array(cap);
      }
      this.uploadBuf.set(page.rows);
      gl.bindTexture(gl.TEXTURE_2D,page.texture);
      gl.bufferData(gl.ARRAY_BUFFER,this.uploadBuf.subarray(0,len),gl.DYNAMIC_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLES,0,48,len/9);
    }
    gl.disable(gl.BLEND);
  }
}

import {Glacier,esc,fmt,fetchData} from './data';
import type {SceneController} from './scene';
export function iceSectionSvg(p:any):string {
 if(!p?.distanceMetres?.length)return'';
 const x=p.distanceMetres as number[],top=p.surfaceMetres as (number|null)[],bed=p.bedMetres as (number|null)[];
 const values=[...top,...bed].filter(v=>v!=null) as number[];const lo=Math.min(...values),hi=Math.max(...values),span=x[x.length-1]||1;
 const X=(v:number)=>34+v/span*258,Y=(v:number)=>16+(hi-v)/(hi-lo||1)*125;
 let paths='',upper='',lower='';
 const finish=()=>{if(!upper)return;paths+=`<path d="${upper} ${lower} Z" fill="#b2d8e5" stroke="#347b98" stroke-width=".8"/>`;upper='';lower='';};
 for(let i=0;i<x.length;i++){if(top[i]==null||bed[i]==null){finish();continue;}if(!upper){upper=`M${X(x[i])},${Y(top[i]!)}`;lower=`L${X(x[i])},${Y(bed[i]!)}`;}else{upper+=` L${X(x[i])},${Y(top[i]!)}`;lower=`L${X(x[i])},${Y(bed[i]!)} `+lower;}}
 finish();
 return `<svg viewBox="0 0 308 175" role="img" aria-label="Source surface and glacier bed, actual native east-west profile"><text x="3" y="18" class="chart-label">${fmt(hi)} m</text><text x="3" y="142" class="chart-label">${fmt(lo)} m</text>${paths}<text x="34" y="163" class="chart-label">0</text><text x="292" y="163" text-anchor="end" class="chart-label">${fmt(span)} m east</text></svg>`;
}
/** Dated reference geometry, shared by the Learn view for every glacier. */
export class IceBodyView {
  manifest: any = null;
  private promise: Promise<any> | null = null;
  private renderId = 0;
  onChange = () => {};
  onReveal = () => {};
  onSelect = (_id: number) => {};
  error: string | null = null;
  opacity = .2;
  private revealTask:Promise<void>|null=null;

  constructor(public scene: SceneController) {}

  async load() {
    if (!this.promise) this.promise = fetchData('/icebody/manifest.json')
      .then(m => { this.error = null; return this.manifest = m; })
      .catch(e => { this.promise = null; this.error = String(e); return null; });
    return this.promise;
  }

  async toggle(glacier: Glacier, enabled: boolean) {
    await this.load();
    if (this.scene.glacier?.id !== glacier.id || this.scene.mode !== 'glacier') return;
    const info = this.manifest?.glaciers?.[String(glacier.id)];
    if (!info) return;
    if (enabled) this.onReveal();
    this.error = null;
    try { await this.scene.setIceBody(info, enabled, this.opacity, this.onChange); }
    catch (e) {
      this.error = String(e);
      if (this.scene.glacier?.id === glacier.id) await this.scene.setIceBody(info, false);
    }
    this.onChange();
  }

  async setBackgroundTransparency(glacier:Glacier,percent:number){
    this.opacity=1-Math.max(50,Math.min(100,percent))/100;
    if(!this.scene.ready)return;
    if(this.scene.iceBodyEnabled){this.scene.setGroundOpacity(this.opacity);return;}
    if(!this.revealTask)this.revealTask=this.toggle(glacier,true).finally(()=>{this.revealTask=null;});
    await this.revealTask;
    if(this.scene.iceBodyEnabled&&this.scene.glacier?.id===glacier.id)this.scene.setGroundOpacity(this.opacity);
  }

  /** Mesh chunk progress changes a label, not the entire lesson DOM. */
  refresh(container: HTMLElement) {
    const button = container.querySelector<HTMLButtonElement>('#body-toggle');
    if (button) {
      button.disabled = !this.scene.ready;
      button.textContent = this.scene.iceBodyLoading ? `Cancel loading · ${this.scene.iceBodyProgress}%` : !this.scene.ready ? '3D requires WebGL2' : this.scene.iceBodyEnabled ? 'Restore map layers' : 'Reveal glacier beneath terrain';
    }
    const slider=container.querySelector<HTMLInputElement>('#body-opacity');if(slider)slider.disabled=!this.scene.ready;
    const error = container.querySelector<HTMLElement>('#body-error');
    if (error) { error.hidden = !this.error; error.textContent = this.error; }
  }

  async render(container: HTMLElement, g: Glacier) {
    const ticket = ++this.renderId;
    if (!this.manifest) {
      container.innerHTML = '<p class="lesson-caption" role="status">Loading geometry sources…</p>';
      await this.load();
      if (!container.isConnected || ticket !== this.renderId) return;
    }
    if (!this.manifest) {
      container.innerHTML = `<p class="data-note">Geometry metadata unavailable: ${esc(this.error || 'source unavailable')}</p><button id="geometry-retry" class="photo-select">Retry</button>`;
      container.querySelector('#geometry-retry')!.addEventListener('click', () => void this.render(container, g));
      return;
    }
    const info = this.manifest.glaciers[String(g.id)];
    if (!info) {
      container.innerHTML = `<p class="data-note">A 3D glacier needs a dated surface and distributed ice thickness. These inputs are not integrated for this glacier.</p><p class="lesson-caption">Explore one with compatible reference geometry:</p><div class="body-bookmarks">${Object.values(this.manifest.glaciers).map((v: any) => `<button data-body-glacier="${v.wgmsId}">${esc(v.name)}</button>`).join('')}</div>`;
      container.querySelectorAll<HTMLElement>('[data-body-glacier]').forEach(b => b.addEventListener('click', () => this.onSelect(Number(b.dataset.bodyGlacier))));
      return;
    }
    const s = info.statistics;
    const y0 = s.surfaceYearOldest?.min || s.surfaceYear?.min;
    const y1 = s.surfaceYearYoungest?.max || s.surfaceYear?.max;
    const epoch = `${y0}${y1 !== y0 ? '–' + y1 : ''}`;
    container.innerHTML = `<p class="body-equation">Surface − thickness = bed</p>
      <p class="lesson-caption">${esc(info.name)} · ${epoch} source geometry · SGI ${esc(info.sgiId)}<br>${fmt(s.volumeM3 / 1e9, 3)} km³ · maximum thickness ${fmt(s.thickness?.max)} m · native ${fmt(info.sourceResolutionMetres)} m grid</p>
      <button id="body-toggle" class="photo-select"></button>
      <label class="body-opacity">Background transparency <output id="body-opacity-value">${Math.round((1-this.opacity) * 100)}%</output><input id="body-opacity" type="range" min="50" max="100" step="1" value="${Math.round((1-this.opacity)*100)}" aria-label="Background transparency"></label>
      <p class="lesson-caption">Reveal the dated glacier reconstruction with its surface, bed and side walls. Imagery, terrain and other map layers fade; the glacier stays opaque. Adjusting transparency also reveals the model. Restore map layers returns their previous appearance.</p>
      <div class="body-profile">${iceSectionSvg(info.crossSection)}</div>
      <div class="body-key"><span><i class="top"></i>Surface</span><span><i class="ice"></i>Ice</span><span><i class="bed"></i>Modelled bed</span></div>
      <p class="lesson-caption">East–west section through the thickest cell. Axes have independent scales; gaps remain gaps. Radar and modelling constrain thickness and bed. This is dated reference geometry, not today's shape.</p>
      <p id="body-error" class="data-note" hidden></p>
      <details class="data-family"><summary>Geometry provenance & uncertainty</summary><p class="lesson-caption">${esc(info.uncertaintyRepresentation)}<br>Mean signed thickness deviations ${fmt(s.thicknessUncertaintyMinus?.mean, 1)} / +${fmt(s.thicknessUncertaintyPlus?.mean, 1)} m. Mesh/source-grid volume ratio ${fmt(s.meshToGridVolumeRatio * 100, 3)}%. Native sample-centre boundaries exclude unsupported isolated samples. All original vertices are retained.</p><div class="source-inline"><a href="${esc(this.manifest.source.url)}" target="_blank" rel="noopener">Swiss Glacier Thickness R2020 ↗</a> · <a href="https://doi.org/10.1017/jog.2021.55" target="_blank" rel="noopener">Scientific method ↗</a> · <a href="/icebody/manifest.json" target="_blank" rel="noopener">Geometry register ↗</a><p>EPSG:2056 → 3857; LN02 heights retained. Context terrain has its own epoch and datum.</p></div></details>`;
    this.refresh(container);
    container.querySelector('#body-toggle')!.addEventListener('click', () => void this.toggle(g, !this.scene.iceBodyEnabled));
    container.querySelector('#body-opacity')!.addEventListener('input', e => {
      const percent=Number((e.target as HTMLInputElement).value);
      container.querySelector('#body-opacity-value')!.textContent = percent + '%';
      void this.setBackgroundTransparency(g,percent);
    });
  }
}

import {Glacier, GlacierData, esc, fmt, FOG_DOI, download, fetchData} from './data';
import {buildLearningModel, LearningModel, LearningControls, defaultLearningControls} from './learning-model';
import {DynamicsGrid, DynamicsFrame, flowParameters} from './ice-dynamics';
import {DynamicsScene} from './dynamics-scene';
import type {SceneController} from './scene';
import type {IceBodyView} from './icebody';
import {assetUrl} from './asset-url';

/** One glacier, one model: climate → surface budget → downhill transport. */
export class LearningView {
  controls: LearningControls = {...defaultLearningControls, years: 50};
  onChange = () => {};
  onVisit = () => {};
  onYear = (_year: number) => {};
  active = false;
  frame: DynamicsFrame | null = null;
  private container: HTMLElement | null = null;
  private glacier: Glacier | null = null;
  private data: GlacierData | null = null;
  private year = 2014;
  private model: LearningModel | null = null;
  private applied: LearningModel | null = null;
  private map: DynamicsScene;
  private gridPromise: Promise<DynamicsGrid> | null = null;
  private worker: Worker | null = null;
  private generation = 0;
  private runId = 0;
  private announcedRun = -1;
  private signature = '';
  private running = false;
  private loading = false;
  private dirty = false;
  private reference = false;
  private showFlow = false;
  private error: string | null = null;

  constructor(private scene: SceneController, private body: IceBodyView) {
    this.map = new DynamicsScene(scene);
  }

  restore(params: URLSearchParams) {
    for (const key of ['temperature', 'snow', 'precipitation', 'years'] as const) {
      const v = Number(params.get('learn-' + key));
      if (params.has('learn-' + key) && Number.isFinite(v)) this.controls[key] = v;
    }
    this.controls.temperature = Math.max(-4, Math.min(6, this.controls.temperature));
    this.controls.snow = Math.max(.5, Math.min(1.5, this.controls.snow));
    this.controls.precipitation = Math.max(0, Math.min(150, this.controls.precipitation));
    this.controls.years = Math.max(5, Math.min(100, Math.round(this.controls.years) || 50));
    const phase = params.get('learn-phase');
    if (phase === 'snow' || phase === 'rain' || phase === 'auto') this.controls.phase = phase;
    this.showFlow = params.get('flow') === '1' || params.get('lesson') === 'flow';
  }

  hash(p: URLSearchParams) {
    if (!this.active) return;
    Object.entries(this.controls).forEach(([k, v]) => p.set('learn-' + k, String(v)));
    if (this.showFlow) p.set('flow', '1');
  }

  render(container: HTMLElement, g: Glacier, d: GlacierData, year: number) {
    this.container = container;
    this.glacier = g;
    this.data = d;
    this.year = year;
    this.active = true;
    if (g.id !== 359) {
      container.innerHTML = `<h3 class="lesson-title">Inside a glacier</h3>
        <p class="lesson-copy">Snow adds mass. Ablation removes it. Gravity moves the ice downhill. Explore the surface and buried bed here, or try the climate experiment at Gries.</p>
        <div id="lesson-reference"></div>
        <button id="lesson-visit" class="primary-action">Try the Gries experiment</button>
        <p class="lesson-caption">The flow experiment needs a compatible bed, valley grid and elevation-band observations. Those inputs are prepared for Gries.</p>`;
      container.querySelector('#lesson-visit')!.addEventListener('click', this.onVisit);
      void this.body.render(container.querySelector('#lesson-reference')!, g);
      return;
    }
    this.model = buildLearningModel(d, year, this.controls);
    if (!this.model) {
      container.innerHTML = '<p class="data-note">No usable dated elevation-band profile is available for this period.</p><div id="lesson-reference"></div>';
      void this.body.render(container.querySelector('#lesson-reference')!, g);
      return;
    }
    const m = this.model;
    container.innerHTML = `<h3 class="lesson-title">A glacier in motion</h3>
      <p class="lesson-lead">Snow and temperature change the <b>mass balance</b>. <b>Ice flow</b> carries that ice downhill.</p>
      <div class="experiment-basis"><b>Starting shape · 2017 · 50 m flow grid</b>
        <label class="budget-year">Measured budget <select id="lesson-year" aria-label="Source year for measured mass balance">${[...new Set((d.mass_balance_band || []).filter(r=>Number.isFinite(r.annual_balance)&&Number.isFinite(r.winter_balance)).map(r=>r.year))].sort((a,b)=>b-a).map(y=>`<option value="${y}" ${y===m.year?'selected':''}>${y}</option>`).join('')}</select></label>
        <span>${esc(m.record.begin_date || 'Interval unreported')} – ${esc(m.record.end_date || '')}</span>
        <a href="${FOG_DOI}" target="_blank" rel="noopener">WGMS observations</a> · <a href="/dynamics/gries-provenance.json" target="_blank" rel="noopener">Geometry sources</a>
      </div>
      <div class="lesson-controls">
        ${this.slider('temperature', 'Temperature change', -4, 6, .5, '°C')}
        ${this.slider('snow', 'Winter snow storage', .5, 1.5, .1, '%')}
        <p class="lesson-caption">100% = observed winter balance, used as a snow-storage proxy.</p>
        ${this.slider('years', 'Experiment duration', 5, 100, 5, 'years')}
        <div class="lesson-actions"><button id="lesson-run" class="primary-action">Run</button><button id="lesson-reset">Reset</button></div>
      </div>
      <p class="lesson-caption experiment-caveat">A constant-climate experiment, not a calendar forecast. Shape and measurement dates are independent.</p>
      <p id="lesson-state" class="lesson-caption" role="status"></p>
      <div id="lesson-dynamics"><div class="flow-progress"><span id="flow-time"></span><b id="flow-status"></b></div><progress id="flow-progress" max="${this.controls.years}" value="0"></progress><div class="flow-results"><div><b id="flow-volume">—</b><span id="flow-change">ice volume</span></div><div><b id="flow-area">—</b><span>model area · ≥1 m ice</span></div></div></div>
      <div id="lesson-output"></div>
      <div class="lesson-key"><span><i></i>Accumulation</span><span><i class="loss"></i>Ablation</span><span><i class="ela"></i>ELA</span></div>
      <label class="flow-option"><input id="lesson-flow" type="checkbox" ${this.showFlow ? 'checked' : ''}> Show ice-flow arrows & extension candidates</label>
      <p class="lesson-caption">Extension candidates indicate where the model stretches the surface. They are not observed crevasses or simulated sérac failures.</p>
      <details class="data-family"><summary>Surface, thickness & bed · native 10 m reference</summary><button id="lesson-return" class="photo-select">Show the 50 m experiment</button><div id="lesson-reference"></div></details>
      <details class="data-family"><summary>Why climate, mass balance & flow?</summary>
      <ol class="glacier-process" aria-label="How this experiment works">
        <li><b>Climate</b><span>Temperature and winter snow change accumulation and ablation.</span></li>
        <li><b>Mass balance</b><span>Their difference adds or removes ice at each elevation. At the equilibrium line (ELA), it is zero.</span></li>
        <li><b>Ice flow</b><span>Gravity redistributes that ice down the valley, including below the ELA.</span></li>
      </ol>
<p class="lesson-copy">Net mass balance combines accumulation (snow added) and ablation (melt, sublimation and other losses). The equilibrium line altitude, ELA, separates positive and negative annual surface balance. Ice can still reach below it because flow brings ice from higher up. Surface elevation = bed elevation + ice thickness.</p></details>
      <details class="data-family"><summary>Sources, assumptions & detailed results</summary>
        <p class="lesson-caption">Observed ${m.year} glacier-wide annual balance: ${fmt(m.record.annual_balance,3)} m w.e.; reported ELA: ${fmt(m.record.ela)} m${typeof m.record.aar==='number'?'; accumulation-area ratio '+fmt(m.record.aar*100)+'%':''}.</p>
        <p class="lesson-copy">The observed elevation-band budget is the starting point. A temperature-index anomaly changes melt; the snow control scales observed winter storage. The same shallow-ice model then evolves thickness and transports ice downhill. Flow alone redistributes volume; accumulation minus ablation changes the total.</p>
        <div id="lesson-profile"></div><p id="flow-diagnostics" class="lesson-caption"></p>
        ${this.slider('precipitation', 'Additional annual precipitation', 0, 150, 10, 'mm w.e./yr')}
        <label class="lesson-select">Phase of added precipitation<select id="lesson-phase"><option value="auto">Temperature-dependent</option><option value="snow">Snow</option><option value="rain">Rain</option></select></label>
        <p class="lesson-caption">Optional addition to the same surface budget. Snow ≤0°C; rain ≥2°C; linear mixture between. Rain heat is included; rainfall-driven sliding is not. Inputs remain constant each model year.</p>
        <p class="lesson-copy">2017 surface and distributed thickness: Swiss Glacier Thickness R2020; bed = surface − thickness. Valley terrain: swissALTI3D edition 2019, with locally aligned Copernicus GLO-30 in cross-border gaps. Terrain editions and acquisition dates differ; see the tile register. Water is masked and the calculation stops at lake or domain limits.</p>
        <p class="lesson-copy">Conservative 2D shallow-ice flow; Glen exponent 3, A=2.4×10⁻²⁴ Pa⁻³ s⁻¹, ice density 900 kg/m³; no sliding. A 5 m fractional-margin scale limits snowfall on negligible tails. End-band gradients are explicitly extended beyond observed elevations. Longitudinal stress, lateral drag, firn evolution and calving are omitted. No calibration to measured velocities or hindcast validation is claimed.</p>
        <a href="/docs/dynamics.md" target="_blank" rel="noopener">Equations, parameters & verification</a> · <a href="https://docs.oggm.org/en/stable/ice-dynamics.html" target="_blank" rel="noopener">Ice-flow physics</a>
        <button id="lesson-export" class="photo-select">Export inputs, sources & computed state</button>
      </details>`;

    container.querySelectorAll<HTMLInputElement>('[data-learning-control]').forEach(input => {
      input.addEventListener('input', () => {
        const key = input.dataset.learningControl as 'temperature' | 'snow' | 'years' | 'precipitation';
        this.controls[key] = Number(input.value);
        this.refreshInputs();
      });
      input.addEventListener('change', () => this.onChange());
    });
    container.querySelector('#lesson-year')!.addEventListener('change', e => this.onYear(Number((e.target as HTMLSelectElement).value)));
    const phase = container.querySelector<HTMLSelectElement>('#lesson-phase')!;
    phase.value = this.controls.phase;
    phase.addEventListener('change', () => { this.controls.phase = phase.value as LearningControls['phase']; this.refreshInputs(); this.onChange(); });
    container.querySelector('#lesson-run')!.addEventListener('click', () => this.running ? this.pause() : void this.run());
    container.querySelector('#lesson-reset')!.addEventListener('click', () => {
      this.controls = {...defaultLearningControls, years: 50};
      this.refreshInputs();
      void this.prepare(false);
      this.onChange();
    });
    container.querySelector('#lesson-flow')!.addEventListener('change', e => {
      this.showFlow = (e.target as HTMLInputElement).checked;
      this.draw();
      this.onChange();
    });
    container.querySelector('#lesson-return')!.addEventListener('click', () => void this.showExperiment());
    container.querySelector('#lesson-export')!.addEventListener('click', () => this.export());
    void this.body.render(container.querySelector('#lesson-reference')!, g);
    this.refreshInputs();
    // Load and display only the reference state. Advancing time always requires Run.
    if (!this.frame && !this.loading) void this.prepare(false);
    else { this.renderState(); this.draw(); }
  }

  private slider(key: 'temperature' | 'snow' | 'years' | 'precipitation', label: string, min: number, max: number, step: number, unit: string) {
    return `<label class="lesson-slider">${label}<output data-learning-output="${key}"></output><input type="range" data-learning-control="${key}" min="${min}" max="${max}" step="${step}" value="${this.controls[key]}" aria-label="${label}" data-unit="${unit}"></label>`;
  }

  private climateSignature(m: LearningModel) { return JSON.stringify([m.year, m.bands.map(b => [b.z, b.value])]); }

  private refreshInputs() {
    if (!this.data || !this.container || this.glacier?.id !== 359) return;
    this.model = buildLearningModel(this.data, this.year, this.controls);
    if (!this.model) return;
    this.dirty = this.climateSignature(this.model) !== this.signature;
    if (this.running) this.pause();
    this.container.querySelectorAll<HTMLInputElement>('[data-learning-control]').forEach(input => {
      const key = input.dataset.learningControl as 'temperature' | 'snow' | 'years' | 'precipitation';
      const value = this.controls[key];
      input.value = String(value);
      this.setText(`[data-learning-output="${key}"]`, key === 'snow' ? Math.round(value * 100) + '%' : (value > 0 && key === 'temperature' ? '+' : '') + fmt(value, key === 'temperature' ? 1 : 0) + ' ' + input.dataset.unit);
    });
    const m = this.model;
    this.container.querySelector('#lesson-output')!.innerHTML = `<span>Surface budget with these inputs</span><strong>${fmt(m.mean, 3)} <small>m w.e./yr</small></strong><p>${m.crossings.length ? 'Imposed ELA: ' + m.crossings.map(v => fmt(v) + ' m').join(', ') : esc(m.status)}</p><small>Weighted over source elevation bands. The evolving glacier has its own area and volume budget.</small>`;
    this.container.querySelector('#lesson-profile')!.innerHTML = this.profile(m);
    this.renderState();
  }

  private async prepare(advance: boolean) {
    if (!this.model || !this.active || this.glacier?.id !== 359) return;
    const generation = ++this.generation;
    this.worker?.postMessage({type: 'pause', id: this.runId});
    const id = ++this.runId;
    const model = this.model;
    this.loading = true;
    this.running = false;
    this.error = null;
    this.renderState();
    try {
      if (!this.gridPromise) this.gridPromise = fetchData<DynamicsGrid>('/dynamics/gries-grid.json.gz').catch(e => { this.gridPromise = null; throw e; });
      const grid = await this.gridPromise;
      if (!this.active || generation !== this.generation) return;
      await this.showExperiment(grid);
      if (!this.active || generation !== this.generation) return;
      if (!this.worker) {
        this.worker = new Worker(assetUrl('/dynamics-worker.js'), {type: 'module'});
        this.worker.onmessage = ({data}) => {
          if (!this.active || data.id !== this.runId) return;
          this.loading = false;
          if (data.error) { this.error = data.error; this.running = false; this.renderState(); return; }
          const sourceChanged = this.announcedRun !== data.id;
          this.announcedRun = data.id;
          this.frame = data.frame;
          this.running = data.running;
          this.renderState();
          this.draw();
          if (sourceChanged || !this.running) this.onChange();
        };
        this.worker.onerror = event => { this.error = event.message || 'The calculation stopped unexpectedly.'; this.running = this.loading = false; this.worker?.terminate(); this.worker = null; this.renderState(); };
        this.worker.postMessage({type: 'init', grid});
      }
      this.applied = model;
      this.signature = this.climateSignature(model);
      this.dirty = this.model ? this.climateSignature(this.model) !== this.signature : false;
      this.running = advance;
      this.worker.postMessage({type: 'reset', id, bands: model.bands, years: advance ? this.controls.years : 0});
    } catch (error) {
      if (generation !== this.generation) return;
      this.error = error instanceof Error ? error.message : String(error);
      this.loading = this.running = false;
      this.renderState();
    }
  }

  private async run() {
    if (this.dirty || !this.frame || !this.worker || this.frame.stats.year >= this.controls.years - 1e-8 || this.frame.stats.boundary) return this.prepare(true);
    await this.showExperiment();
    if (!this.active || !this.worker) return;
    this.running = true;
    this.worker.postMessage({type: 'run', id: this.runId, years: this.controls.years});
    this.renderState();
    this.onChange();
  }

  private pause() {
    this.worker?.postMessage({type: 'pause', id: this.runId});
    this.running = false;
    this.renderState();
  }

  showReference() {
    ++this.generation;
    this.loading = false;
    this.pause();
    this.reference = true;
    this.map.close();
    this.renderState();
  }

  get isExperimentVisible() { return this.active && this.glacier?.id === 359 && !this.reference; }

  updateReference() {
    if (this.reference && !this.scene.iceBodyEnabled && !this.scene.iceBodyLoading) {
      this.reference = false;
      if (this.active && this.glacier?.id === 359 && this.gridPromise) void this.showExperiment();
    }
    const host = this.container?.querySelector<HTMLElement>('#lesson-reference');
    if (host) this.body.refresh(host);
  }

  sceneReady() {
    if (this.isExperimentVisible && this.gridPromise) void this.showExperiment();
  }

  private async showExperiment(grid?: DynamicsGrid) {
    if (!this.active || this.glacier?.id !== 359) return;
    this.reference = false;
    if (this.scene.iceBodyEnabled) await this.scene.setIceBody(null, false);
    const source = grid || await this.gridPromise;
    if (!this.active || this.glacier?.id !== 359 || !source) return;
    await this.map.open(source);
    this.draw();
    this.updateReference();
    this.renderState();
  }

  private draw() {
    if (this.active && !this.reference && this.frame && this.applied) this.map.update(this.frame, this.applied, this.showFlow ? 'flow' : 'budget');
  }

  private setText(selector: string, value: string) {
    const node = this.container?.querySelector(selector);
    if (node && node.textContent !== value) node.textContent = value;
  }

  private renderState() {
    if (!this.container || this.glacier?.id !== 359) return;
    const s = this.frame?.stats;
    const button = this.container.querySelector<HTMLButtonElement>('#lesson-run');
    if (button) {
      button.disabled = this.loading;
      button.textContent = this.running ? 'Pause' : !this.dirty && s && s.year > 0 && s.year < this.controls.years && !s.boundary ? 'Resume' : 'Run';
    }
    this.setText('#lesson-state', this.error ? 'Calculation unavailable: ' + this.error : this.loading ? 'Loading the reference grid…' : this.reference ? 'Viewing the dated 10 m reference geometry. Run returns to the experiment.' : this.dirty && s ? 'Inputs changed. The map keeps the previous result until Run starts again from 2017.' : s?.boundary ? s.boundary + ' Calculation stopped at its spatial limit.' : this.running ? 'Computing ice transport. You can pause and inspect this state.' : s?.year ? 'Paused or completed. Adjust the climate to start a new experiment.' : '2017 starting geometry. Adjust the inputs, then Run.');
    this.setText('#flow-time', `${fmt(s?.year || 0, 1)} / ${this.controls.years} model years`);
    this.setText('#flow-status', this.running ? 'Running' : '');
    const progress = this.container.querySelector<HTMLProgressElement>('#flow-progress');
    if (progress) { progress.max = this.controls.years; progress.value = s?.year || 0; }
    if (!s) return;
    this.setText('#flow-volume', fmt(s.volumeM3 / 1e9, 3) + ' km³');
    this.setText('#flow-change', 'ice volume · ' + fmt((s.volumeM3 / s.initialVolumeM3 - 1) * 100, 1) + '%');
    this.setText('#flow-area', fmt(s.areaM2 / 1e6, 2) + ' km²');
    this.setText('#flow-diagnostics', `Maximum model surface speed ${fmt(s.maxSurfaceSpeed, 1)} m/yr. Down-valley reach change ${fmt(Math.round(s.reachChangeM / 50) * 50)} m (50 m diagnostic, not a measured terminus). Mass-closure error ${fmt(s.budgetErrorM3, 4)} m³.`);
  }

  private export() {
    download('Gries-experiment.json', JSON.stringify({type: 'sensitivity-experiment-not-calibrated-forecast', wgmsId: 359, source: FOG_DOI, referenceGeometryYear: 2017, appliedModel: this.applied, pendingControls: this.controls, inputsChanged: this.dirty, flowParameters, provenance: '/dynamics/gries-provenance.json', result: this.frame ? {stats: this.frame.stats, thickness: Array.from(this.frame.thickness), surfaceVelocityEast: Array.from(this.frame.u), surfaceVelocityNorth: Array.from(this.frame.v)} : null}, null, 2), 'application/json');
  }
 private profile(m:LearningModel){const w=304,h=190,L=42,R=10,T=14,B=27,zlo=m.bands[0].lower,zhi=m.bands.at(-1)!.upper,lo=Math.min(-1,...m.bands.map(b=>Math.min(b.value,b.observed))),hi=Math.max(1,...m.bands.map(b=>Math.max(b.value,b.observed))),x=(v:number)=>L+(v-lo)/(hi-lo)*(w-L-R),y=(z:number)=>h-B-(z-zlo)/(zhi-zlo)*(h-T-B);let s=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Observed and prescribed annual balance by elevation"><line x1="${x(0)}" x2="${x(0)}" y1="${T}" y2="${h-B}" stroke="#abbac0"/>`;for(const z of[zlo,Math.round((zlo+zhi)/200)*100,zhi])s+=`<text x="${L-6}" y="${y(z)+3}" text-anchor="end">${z}</text>`;for(const field of['observed','value']as const){let path='';m.bands.forEach((b,i)=>{path+=`${!i||m.bands[i-1].upper!==b.lower?'M':'L'}${x(b[field])},${y(b.z)} `;});s+=`<path d="${path}" fill="none" stroke="${field==='observed'?'#83929a':'#c86c45'}" stroke-width="2" ${field==='observed'?'stroke-dasharray="3 3"':''}/>`;}for(const z of m.crossings)s+=`<line x1="${L}" x2="${w-R}" y1="${y(z)}" y2="${y(z)}" stroke="#548da6" stroke-dasharray="3 3"/>`;for(const v of[lo,0,hi])s+=`<text x="${x(v)}" y="${h-8}" text-anchor="middle">${fmt(v,1)}</text>`;return s+'<text x="8" y="10">m</text><text x="250" y="184">m w.e.</text></svg><p class="lesson-caption">Dashed: source band means. Orange: prescribed climate. The flow model explicitly extends end-band gradients beyond observed elevations.</p>';}

  close() {
    if (!this.active) return;
    this.active = false;
    ++this.generation;
    ++this.runId;
    this.worker?.terminate();
    this.worker = null;
    this.running = this.loading = this.reference = false;
    this.signature = '';
    this.frame = null;
    this.applied = null;
    this.map.close();
  }
}

// SPDX-FileCopyrightText: tuberry
// SPDX-FileCopyrightText: NowLoadY
// SPDX-License-Identifier: GPL-3.0-or-later

import St from 'gi://St';
import Cogl from 'gi://Cogl';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as T from './util.js';
import * as F from './fubar.js';
import {Key as K} from './const.js';

const {$, $_, $$, hub} = T;

const blend = (color, mix = T.id, tint = []) => T.unit(color, x => [x.red, x.green, x.blue, x.alpha].map((y, i, a) => mix(y / 255, tint[i], i, a)));

function findMaxLE(sorted, value, lower = 0, upper = sorted.length - 1) { // sorted: ascending
    if(sorted[upper] <= value) {
        return upper;
    } else {
        while(lower <= upper) {
            let index = (lower + upper) >>> 1;
            if(sorted[index] <= value && sorted[index + 1] > value) return index;
            else if(sorted[index] > value) upper = index - 1;
            else lower = index + 1;
        }
        return -1;
    }
}

class Text extends Clutter.Text {
    static {
        T.enrol(this, {upright: false, advance: 0, section: 1 - Number.EPSILON});
    }

    constructor(parent, param) {
        parent.add_child(super({offscreenRedirect: Clutter.OffscreenRedirect.ALWAYS, ...param})[$].$buildWidgets());
    }

    $buildWidgets() {
        let move = (u, a) => u ? new Graphene.Point().init(0, -Math.round(a)) : new Graphene.Point().init(-Math.round(a), 0);
        let rect = (s, w, h) => s < 0 ? new Graphene.Rect().init(w * (1 + s), 0, w * -s, h) : new Graphene.Rect().init(0, 0, w * s, h);
        this[$$].bind_property_full([
            ['upright', 'rotation-angle-z', x => x ? 90 : 0],
            ['upright', 'translation-x', x => x ? this.height : 0],
            ['height', 'translation-x', x => this.upright ? x : 0],
            ['upright', 'position', x => move(x, this.advance)],
            ['advance', 'position', x => move(this.upright, x)],
            ['section', 'clip-rect', x => rect(x, ...this.get_size())],
            ['size', 'clip-rect', ({width: w, height: h}) => rect(this.section, w, h)],
        ].map(x => this.augment(x))).connect('notify::upright',
            (() => this.get_layout().get_context().set_base_gravity(this.upright ? Pango.Gravity.EAST : Pango.Gravity.AUTO))[$].call());
    }

    augment([from, to, turn, gobj = this]) {
        return [from, gobj, to, T.SYNC, (_b, v) => [true, turn(v)], null];
    }

    attune(txt) {
        ['text', 'font-description', 'advance', 'upright'].forEach(x => txt.bind_property(x, this, x, T.SYNC));
        txt.bind_property_full(...this.augment(['section', 'section', v => v - 1]));
    }
}

class PaperBase extends St.Widget {
    static {
        T.enrol(this, {vivid: false});
    }

    constructor(gset, parent, vivid) {
        parent.add_child(super({layoutManager: new Clutter.FixedLayout(), clipToAllocation: true, vivid}));
        this.$set = gset.tie(this, [K.PRGR], null, () => this.$repaint(), [[K.ICLR, F.Setting.pigment],
            [K.ACLR, F.Setting.pigment]], null, () => this.$syncColor());
        this[$].$buildWidgets()[$].$bindSettings().$buildSources();
    }

    $buildWidgets() {
        this.$txt = new Text(this);
        this.$txt0 = new Text(this)[$].attune(this.$txt);
        this.$clearLyric();
    }

    get cyclic() { return this.$pos < 0; }
    get prolix() { return this.$txt.width > this.$span; }

    $sync({active, inactive, font}) {
        if(active) this.$txt.set_color(active);
        if(inactive) this.$txt0.set_color(inactive);
        if(font) {
            this.$txt.set_font_description(font);
            let ratio = font.get_size() / Pango.SCALE / 12;
            this.$loop = {slowness: 30 / ratio, delay: 6 * 16 * ratio};
        }
    }

    $repaint() {
        if(this.cyclic) {
            this.$txt.section = this.vivid ? 1 : 0;
            this.$txt.advance = this.prolix ? Math.max(0, Math.round((this.moment / this.$loop.slowness) % (this.$loop.delay + this.$txt.width / 2) - this.$loop.delay)) : 0;
        } else {
            this.$txt.section = this[K.PRGR] ? this.$pos : this.vivid ? 1 : 0;
            this.$txt.advance = this.prolix ? Math.clamp(Math.round(this.$txt.width * this.$pos - this.$span / 2), 0, this.$txt.width - this.$span) : 0;
        }
    }

    $clearLyric() {
        this.$len = this.$pos = 0;
        this.setLyrics(this.$txt.text = this.song = this.$lrc = '');
    }

    clearLyric() {
        this.$clearLyric();
        this.$repaint();
    }

    setMoment(moment) {
        this.moment = moment;
        if(!this.visible) return;
        let {$pos: pos, $lrc: lrc} = this;
        [this.$pos, this.$lrc] = this.getLyric();
        let diff = this.$lrc !== lrc;
        if(diff) {
            this.$txt.set_text(this.$lrc);
            if(this.cyclic && this.prolix) this.$txt.set_text((this.$lrc + ' '.repeat(17)).repeat(2));
        }
        if(diff || (this[K.PRGR] && this.$pos !== pos) || this.prolix) this.$repaint();
    }

    getLyric(now = this.moment) {
        let index = findMaxLE(this.$tags, now);
        if(index < 0) return [-1, this.song];
        let key = this.$tags[index];
        let [len, lrc] = this.$lrcs.get(key);
        return [len > 0 ? (now - key) / len : 0, lrc];
    }

    setLength(len) {
        this.$len = len;
        if(!this.$lrcs.size) return;
        let end = this.$tags.at(-1);
        this.$lrcs.set(end, [Math.max(len - end, 0), this.$lrcs.get(end).at(-1)]);
    }

    setLyrics(lyrics) {
        this.$lrcs = lyrics.split(/\n/)
            .reduce((p, x) => {
                let i = x.lastIndexOf(']') + 1;
                if(i === 0) return p;
                let l = x.slice(i).trim();
                x.slice(0, i).match(/(?<=\[)[.:\d]+(?=])/g)
                    ?.forEach(t => p.push([Math.round(t.split(':').reduce((q, y) => parseFloat(y) + q * 60, 0) * 1000), l]));
                return p;
            }, []).sort(([x], [y]) => x - y)
            .reduce((p, [t, l], i, a) => p.set(t, [(a[i + 1]?.[0] ?? Math.max(this.$len ?? 0, t)) - t, l]), new Map());
        this.$tags = this.$lrcs.keys().toArray();
    }
}

export class Panel extends PaperBase {
    static {
        T.enrol(this);
        this.QS = Main.panel.statusArea.quickSettings;
    }

    constructor(tray, set) {
        super(set, tray.$box, false);
        [this.$txt, this.$txt0].forEach(x => x.add_constraint(new Clutter.AlignConstraint({source: this, alignAxis: Clutter.AlignAxis.Y_AXIS, factor: 0.5})));
    }

    $bindSettings() {
        this.$set.tie(this, [[['$span', K.PNWD], x => this.set_width(x), () => this.$repaint()]]);
    }

    $buildSources() {
        this.$src = F.Source.tie(this, new F.Source.Handler(Panel.QS, 'style-changed',
            (x => this[$].$syncColor().$sync({font: x.get_theme_node().get_font()}))[$].call(null, Panel.QS)));
    }

    $syncColor() {
        let fgcolor = Panel.QS.get_theme_node().get_foreground_color();
        let boost = c => new Cogl.Color()[$].init_from_4f(...blend(c, (x, y, i, a) => i < 3 ? y + (x - y) * a[3] / 255 : y, blend(fgcolor)));
        this.$sync({active: boost(this[K.ACLR][hub]()), inactive: boost(this[K.ICLR][hub](() => fgcolor))});
    }
}

class DecorEffect extends Clutter.ShaderEffect {
    static {
        T.enrol(this, {u_area: null, u_color: null, u_style: null});
    }

    constructor(actor) {
        actor.add_effect(super({name: 'decor', enabled: false})[$].$buildWidgets());
    }

    $buildWidgets() {
        this[$].uniforms(prop => {
            this[prop] = [];
            let uniform = prop.replaceAll('-', '_');
            this.connect(`notify::${prop}`, () => this[$].set_uniform_float(uniform, this[prop].length, this[prop]).queue_repaint());
        })[$$].bind_property_full([
            ['u-area', 'enabled', v => this.u_style[0] >= 0 && v[2] > 5],
            ['u-style', 'enabled', v => v[0] >= 0 && this.u_area[2] > 5],
        ].map(x => Text.prototype.augment.call(this, x)));
    }

    affect(uniform, ...value)  {
        if(!T.homolog(this[uniform], value)) this[uniform] = value;
    };

    uniforms(callback) {
        this.constructor.list_properties().forEach(({name: p}) => p.startsWith('u-') && callback(p));
    }

    vfunc_get_static_snippet() {
        return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, /* glsl */ `
            uniform vec4 u_area;
            uniform vec4 u_color;
            uniform float u_style;
            float edge(float d, float a) { return 1. - smoothstep(-a, a, d); }
        `, /* glsl */ `
            vec2 uv = cogl_tex_coord_in[0].st;
            vec4 ret = texture2D(cogl_sampler0, uv);

            if(u_style < .5) { // outline
                const int r = 1; // sample range
                float ma = ret.a;
                for(int x = -r; x <= r; x++) {
                    for(int y = -r; y <= r; y++) {
                        if((x != 0 || y != 0) && x * x + y * y <= r * r)
                            ma = max(ma, texture2D(cogl_sampler0, uv + vec2(float(x), float(y)) / u_area.zw).a);
                    }
                }
                ret += vec4(u_color.rgb, 1) * u_color.a * (1. - ret.a) * max(ma - ret.a, 0.);
            } else { // rounded rect
                const int e = 1; // 1px inset to avoid clipping
                vec2 m = u_area.yw * .5 - e;
                float r = min(m.x, m.y) * .5;
                vec2 q = abs(uv * u_area.zw - (vec2(u_area.x, 0.) + e) - m) - m + r;
                float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; // sdf
                ret += vec4(u_color.rgb, 1) * u_color.a * (1. - ret.a) * edge(d, max(fwidth(d), .001));
            }

            cogl_color_out = ret;
        `);
    }
}

export class Desktop extends PaperBase {
    static {
        T.enrol(this);
    }

    constructor(drag, gset) {
        super(gset, Main.uiGroup, true).setDrag(drag);
    }

    $buildWidgets() {
        super.$buildWidgets();
        let vfx = new DecorEffect(this.$txt);
        let vfx0 = new DecorEffect(this.$txt0);
        this.$decor = (...xs) => vfx.affect(...xs);
        vfx.uniforms(p => vfx.bind_property(p, vfx0, p, T.SYNC));
    }

    $bindSettings() {
        this.$set.tie(this, [[K.FONT, x => this.$sync({font: Pango.FontDescription.from_string(x)})]],
            [[K.ORNT, x => { this.$txt.upright = !!x; }], K.SITE], () => this.$transform(), () => this.$repaint(),
            [K.DCTP, [K.DCLR, F.Setting.pigment, () => this.$syncColor()]], () => this.$decor('u_style', this[K.DCLR] ? this[K.DCTP] : -1));
    }

    $buildSources() {
        this.$src = F.Source.tie(this, {drag: new F.Source(() => this.$genDND(), false)},
            new F.Source.Handler(F.theme(), 'changed', (() => this.$syncColor())[$].call()));
    }

    $repaint() {
        super.$repaint();
        let {advance: a, width: w, height: h} = this.$txt;
        this.$decor('u_area', a, Math.min(w, this.$span), w, h);
    }

    $genDND() {
        this.$transform(global.get_pointer());
        return DND.makeDraggable(this)[$_](it => T.inject(it,
            'destroy', () => () => it._dragComplete(),
            '_updateCursor', (o, f) => x => f.call(o, x === Clutter.CursorType.NO_DROP ? Clutter.CursorType.MOVE : x),
            '_dragActorDropped', () => () => {
                it.destroy();
                it._updateCursor(Clutter.CursorType.DEFAULT);
                this.$set[$$].set([[K.SITE, this.get_position()], [K.DRAG, false]]);
                return true;
            }));
    }

    setDrag(drag) {
        if(drag) Main.layoutManager.trackChrome(this);
        else Main.layoutManager.untrackChrome(this);
        Shell.util_set_hidden_from_pick(this, !drag);
        this.set({reactive: drag, style: drag ? 'border: 4px dashed orange;' : null}); // dashed N/A cf. https://discourse.gnome.org/t/does-gnome-css-support-dashed-and-dotted-borders/33938
        this.$src.drag.toggle(drag);
    }

    $transform([x, y] = this[K.SITE]) {
        this.set_position(x, y);
        let {width: w, height: h} = Main.layoutManager.findMonitorForPoint(x, y) ?? global.stage;
        if(this[K.ORNT]) this.set_size(-1, this.$span = Math.max(0, h - y));
        else this.set_size(this.$span = Math.max(0, w - x), -1);
    }

    $syncColor() {
        this.$sync({active: this[K.ACLR][hub](), inactive: this[K.ICLR][hub](a => F.theme().get_accent_color()[1][$].alpha(a))});
        this.$decor('u_color', ...blend(this[K.DCLR][hub](a => blend(this.$txt0.color, (x, _y, i) => i < 3 ? 1 - x : a / 255))));
    }
}

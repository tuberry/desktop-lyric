// SPDX-FileContributor: NowLoadY
// SPDX-FileCopyrightText: tuberry
// SPDX-License-Identifier: GPL-3.0-or-later

import St from 'gi://St';
import Cogl from 'gi://Cogl';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as T from './util.js';
import * as F from './fubar.js';
import {Key as K} from './const.js';

const {$, $_, $$, hub} = T;

const rgba = ({red: r, green: g, blue: b, alpha: a}) => [r, g, b, 255].map(x => x * a / 65025); // premultiplied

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

class CaptionEffect extends Clutter.ShaderEffect {
    static uniforms = ['u_moment', 'u_chrome', 'u_metrics', 'u_ambient', 'u_expired', 'u_pending'];

    static {
        T.enrol(this, Object.fromEntries(this.uniforms.map(x => [x, null])));
    }

    constructor(actor) {
        actor.add_effect(super({name: 'caption'})[$].$buildWidgets());
    }

    $buildWidgets() {
        CaptionEffect.uniforms.forEach(uniform => {
            let p = uniform.replaceAll('_', '-');
            this[$][p]([]).connect(`notify::${p}`, () => { this.set_uniform_float(uniform, this[p].length, this[p]); this.queue_repaint(); });
        });
    }

    affect(uniform, ...value)  {
        if(!T.homolog(this[uniform], value)) this[uniform] = value;
    }

    vfunc_get_static_snippet() {
        return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, /* glsl */ `
            uniform float u_chrome;
            uniform float u_moment;
            uniform vec4 u_metrics;
            uniform vec4 u_ambient;
            uniform vec4 u_expired;
            uniform vec4 u_pending;
            float edge(float d, float a) { return 1. - smoothstep(-a, a, d); }
        `, /* glsl */ `
            vec2 uv = cogl_tex_coord_in[0].st;
            vec4 tex = texture2D(cogl_sampler0, uv);
            vec4 ret = (uv.x < u_moment ? u_expired : u_pending) * tex.a;

            if(u_ambient.a > 0.) {
                if(u_chrome == 0.) { // outline
                    const int r = 1; // sample range
                    float ma = tex.a;
                    for(int x = -r; x <= r; x++) {
                        for(int y = -r; y <= r; y++) {
                            if((x != 0 || y != 0) && x * x + y * y <= r * r)
                                ma = max(ma, texture2D(cogl_sampler0, uv + vec2(float(x), float(y)) / u_metrics.zw).a);
                        }
                    }
                    ret += u_ambient * (1. - ret.a) * max(ma - tex.a, 0.);
                } else if(u_chrome == 1.) { // bgcolor
                    const int e = 1; // 1px inset to avoid clipping
                    vec2 m = u_metrics.yw * .5 - e;
                    float r = min(m.x, m.y) * .5;
                    vec2 q = abs(uv * u_metrics.zw - (vec2(u_metrics.x, 0.) + e) - m) - m + r;
                    float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; // sdf
                    ret += u_ambient * (1. - ret.a) * edge(d, max(fwidth(d), .001));
                }
            }

            cogl_color_out = ret;
        `);
    }
}

class Text extends Clutter.Text {
    static {
        T.enrol(this, {upright: false, advance: 0});
    }

    constructor(parent, param) {
        parent.add_child(super({offscreenRedirect: Clutter.OffscreenRedirect.ALWAYS, ...param})[$].$buildWidgets());
    }

    $buildWidgets() {
        this.$effect = new CaptionEffect(this);
        this[$$].bind_property_full([
            ['upright', 'rotation-angle-z', x => x ? 90 : 0],
            ['upright', 'x', x => x ? this.height : 0],
            ['height', 'x', x => this.upright ? x : 0],
            ['upright', 'translation-x', x => x ? 0 : -this.advance],
            ['advance', 'translation-x', x => this.upright ? 0 : -x],
            ['upright', 'translation-y', x => x ? -this.advance : 0],
            ['advance', 'translation-y', x => this.upright ? -x : 0],
        ].map(x => this.augment(x))).connect('notify::upright', (() => this.get_layout().get_context()
                .set_base_gravity(this.upright ? Pango.Gravity.EAST : Pango.Gravity.AUTO))[$].call());
    }

    augment([from, to, turn, gobj = this]) {
        return [from, gobj, to, T.SYNC, (_b, v) => [true, turn(v)], null];
    }

    tint(colors) {
        for(let u in colors) this.$effect.affect(u, ...colors[u]);
    }
}

class PaperBase extends St.Widget {
    static {
        T.enrol(this, {vivid: false});
    }

    constructor(gset, parent, vivid) {
        parent.add_child(super({layoutManager: new Clutter.FixedLayout(), clipToAllocation: true, vivid}));
        this.$set = gset.tie(this, [K.PRGR], null, () => this.$repaint(), [[K.PCLR, F.Setting.pigment],
            [K.ECLR, F.Setting.pigment]], null, () => this.$syncColor());
        this[$].$buildWidgets()[$].$bindSettings().$buildSources();
    }

    $buildWidgets() {
        this.$txt = new Text(this);
        this.$clearLyric();
    }

    get cyclic() { return this.$pos < 0; }
    get prolix() { return this.$txt.width > this.$span; }

    $setFont(font) {
        this.$txt.set_font_description(font);
        let ratio = font.get_size() / Pango.SCALE / 12;
        this.$loop = {slowness: 30 / ratio, delay: 6 * 16 * ratio};
    }

    $repaint() {
        if(this.cyclic) {
            this.$txt.$effect.affect('u_moment', this.vivid ? 1 : 0);
            this.$txt.advance = this.prolix ? Math.max(0, Math.round(this.moment / this.$loop.slowness % (this.$loop.delay + this.$txt.width / 2) - this.$loop.delay)) : 0;
        } else {
            this.$txt.$effect.affect('u_moment', this[K.PRGR] ? this.$pos : this.vivid ? 1 : 0);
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
        this.$txt.add_constraint(new Clutter.AlignConstraint({source: this, alignAxis: Clutter.AlignAxis.Y_AXIS, factor: 0.5}));
    }

    $bindSettings() {
        this.$set.tie(this, [[['$span', K.PNWD], x => this.set_width(x), () => this.$repaint()]]);
    }

    $buildSources() {
        this.$src = F.Source.tie(this, new F.Source.Handler(Panel.QS, 'style-changed',
            (x => this[$].$syncColor().$setFont(x.get_theme_node().get_font()))[$].call(null, Panel.QS)));
    }

    $syncColor() {
        let fgcolor = Panel.QS.get_theme_node().get_foreground_color();
        let blend = (fg => color => color === fgcolor ? fg : rgba(color).map((x, i, a) => x + fg[i] * (1 - a[3])))(rgba(fgcolor));
        this.$txt.tint({u_expired: blend(this[K.ECLR][hub]()), u_pending: blend(this[K.PCLR][hub](() => fgcolor))});
    }
}

export class Desktop extends PaperBase {
    static {
        T.enrol(this);
    }

    constructor(drag, gset) {
        super(gset, Main.uiGroup, true).setDrag(drag);
        this.$txt.$effect.bind_property_full('u-metrics', this.$txt.$effect, 'enabled', T.SYNC, (_b, v) => [true, v[2] > 5], null); // HACK: workaround for residual bgcolor effect when there's no text
    }

    $bindSettings() {
        this.$set.tie(this, [
            [K.ACLR, F.Setting.pigment, () => this.$syncColor()],
            [K.AMBT, x => this.$txt.$effect.affect('u_chrome', x)],
            [K.FONT, x => this.$setFont(Pango.FontDescription.from_string(x))],
        ], [[K.ORNT, x => { this.$txt.upright = !!x; }], K.SITE], () => this.$transform(), () => this.$repaint());
    }

    $buildSources() {
        this.$src = F.Source.tie(this, {drag: new F.Source(() => this.$genDND(), false)},
            new F.Source.Handler(F.theme(), 'changed', (() => this.$syncColor())[$].call()));
    }

    $repaint() {
        super.$repaint();
        let {advance: a, width: w, height: h} = this.$txt;
        this.$txt.$effect.affect('u_metrics', a, Math.min(w, this.$span), w, h);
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
        if(this[K.ORNT]) this.set_size(0.18 * w, this.$span = Math.max(0, h - y));
        else this.set_size(this.$span = Math.max(0, w - x), -1);
    }

    $syncColor() {
        let fgcolor = this[K.PCLR][hub](a => F.theme().get_accent_color()[1][$].alpha(a));
        this.$txt.tint({
            u_pending: rgba(fgcolor),
            u_expired: rgba(this[K.ECLR][hub]()),
            u_ambient: rgba(this[K.ACLR][hub](a => new Cogl.Color({red: 255 - fgcolor.red, green: 255 - fgcolor.green, blue: 255 - fgcolor.blue, alpha: a}))),
        });
    }
}

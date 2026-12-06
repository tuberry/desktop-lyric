// SPDX-FileCopyrightText: tuberry
// SPDX-License-Identifier: GPL-3.0-or-later

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import GLib from 'gi://GLib';

import * as UI from './ui.js';
import * as T from './util.js';
import {Key as K, URL} from './const.js';

const {$, $$} = T;
const {_, _G} = UI;

class Players extends Gtk.MenuButton {
    static {
        UI.enrol(this, GLib.strv_get_type());
    }

    constructor(field) {
        super({valign: Gtk.Align.CENTER, label: _('Pinned'), popover: new Gtk.Popover()})[UI.ship](field)[$]
            .bind_property_full(UI.slot, this.popover, 'child', T.SYNC, (_b, v) => [true, v?.length
                ? new Adw.WrapBox({childSpacing: 8, lineSpacing: 8, naturalLineLength: 256})[$$]
                .append(v.map(x => new Gtk.Button({child: new UI.Sign('window-close-symbolic', true)[$].setup('', x)})[$]
                    .add_css_class('destructive-action')[$].connect('clicked', () => this[UI.dock](this[UI.slot].filter(y => y !== x)))))
                : new Gtk.Button({label: _G('(None)'), sensitive: false})], null);
    }
}

class DesktopLyricPrefs extends UI.Page {
    static {
        T.enrol(this);
    }

    $buildWidgets() {
        let astext = 'https://www.freedesktop.org/wiki/Specifications/mpris-spec/metadata/#xesam:astext';
        return [[null, [
            [[_('_Show progress')], new UI.Switch(K.PRGR)],
            [[_('_Refresh interval')], new UI.Spin(K.TICK, 16, 500, 10, _('ms'))],
            [[_('S_ystray')], new UI.Drop(K.AREA, [_('Left'), _('Center'), _('Right')], _('Position')),
                new UI.Spin(K.PNWD, 100, 800, 50, _('px'), _('Panel lyric width'))],
            [[_('_Color')], new UI.Color(K.ECLR, _('Expired color')), new UI.Color(K.PCLR, _('Pending color'))],
            [[_('Play_er')], new UI.Drop(K.PLCY, [_('Prefer'), _('Only')]), new Players(K.PLST)],
        ]], [[[_('Desktop')]], [
            [[_('_Mobilize'), _('Allow dragging to displace')], new UI.Switch(K.DRAG)],
            [[_('_Font')], new UI.Font(K.FONT)],
            [[_('_Ambience')], new UI.Drop(K.AMBT, [_('Outline'), _('Background')], _('Type')), new UI.Color(K.ACLR, _('Ambient color'))],
            [[_('_Orientation')], new UI.Drop(K.ORNT, [_('Horizontal'), _('Vertical')])],
        ]], [[[_('Online'), _('Try to download and save the missing lyrics')], new UI.Switch(K.ONLN)], [
            [[_('_Provider'), _('Prefer <a href="%s">lyrics from Mpris metadata</a>').format(astext)],
                new UI.Help(({h}) => [h(_('URL')), [
                    [_('NetEase Cloud'), `<a href="${URL.NCM}">${URL.NCM}</a>`],
                    [_('LRCLIB'), `<a href="${URL.LRCLIB}">${URL.LRCLIB}</a>`],
                ]]), new UI.Drop(K.PRVD, [_('NetEase Cloud'), _('NetEase Cloud (Trans)'), _('LRCLIB')])],
            [[_('F_allback'), _('Use the first result when searches cannot be matched precisely')], new UI.Switch(K.FABK)],
            [[_('_Location'), _('Filename format: <i>Title-Artist1,Artist2-Album.lrc</i>')],
                new UI.File(K.PATH, {folder: true, size: true, open: true})],
        ]]];
    }
}

export default class extends UI.Prefs { $klass = DesktopLyricPrefs; }

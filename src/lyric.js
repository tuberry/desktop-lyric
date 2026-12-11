// SPDX-FileCopyrightText: tuberry
// SPDX-License-Identifier: GPL-3.0-or-later

import Soup from 'gi://Soup';

import * as T from './util.js';
import * as F from './fubar.js';
import {Key as K, URL} from './const.js';

const {$_} = T;

async function queryNCMLyric(param, song, client, cancel, fallback) {
    let singer = song.artist.toSorted(),
        {songs} = JSON.parse(await T.request(`${URL.NCM}api/search/get/web?`,
            cancel, {s: Lyric.term(song), limit: '30', type: '1'}, {client})).result,
        match = ({name: u, album: {name: v}, artists: w}, {title: x, album: y}, z) =>
            x === u && (!y || y === v) && (!z.length || T.homolog(z, w.map(a => a.name).sort())),
        {id} = songs.toSorted((a, b) => Math.abs(a.duration - song.length) - Math.abs(b.duration - song.length))
            .find(x => match(x, song, singer)) ?? (fallback && songs[0]);
    return JSON.parse(await T.request(`${URL.NCM}api/song/lyric?`,
        cancel, {id: id.toString(), lv: '0', ...param}, {client})); // kv/tv/rv/yv
}

const Provider = [
    class Netease {
        static async fetch(...args) {
            return (await queryNCMLyric(null, ...args)).lrc.lyric;
        }
    },
    class NeteaseTrans {
        static async fetch(...args) {
            let res = await queryNCMLyric({tv: '0'}, ...args);
            return res.tlyric.lyric || res.lrc.lyric;
        }
    },
    class LRCLIB { // Ref: https://lrclib.net/docs
        static async fetch(song, client, cancel, fallback) {
            let length = song.length / 1000; // ms to s
            let params = {client, header: {'User-Agent': 'Desktop Lyric/v0.1 (https://github.com/tuberry/desktop-lyric)'}}; // TODO: ? import metadata.json
            try {
                let {title: track_name, artist, album: album_name} = song;
                return JSON.parse(await T.request(`${URL.LRCLIB}api/get?`, cancel,
                    {track_name, artist_name: artist.join(', '), album_name, duration: String(length)}, params)).syncedLyrics;
            } catch(e) {
                if(F.Source.Cancel.expected(e)) throw e;
                let singer = song.artist.join(' ').length, // HACK: messy separator, e.g. https://lrclib.net/api/search?q=%E5%A4%B1%E7%9C%A0%E9%A3%9E%E8%A1%8C
                    songs = JSON.parse(await T.request(`${URL.LRCLIB}api/search?`, cancel, {q: Lyric.term(song)}, params))
                        .filter(x => x.syncedLyrics).sort((a, b) => Math.abs(a.duration - length) - Math.abs(b.duration - length)),
                    match = ({trackName: u, albumName: v, artistName: w}, {title: x, album: y}, z) =>
                        x === u && (!y || y === v) && (!z || z === w.length);
                return (songs.find(x => match(x, song, singer)) ?? (fallback && songs[0])).syncedLyrics;
            }
        }
    },
];

export default class Lyric extends F.Mortal {
    static NONE = '-';

    static term({title, artist, album}, sepTitle = ' ', sepArtist = ' ', useAlbum = false) {
        return [title, artist.join(sepArtist), useAlbum ? album : ''].filter(T.id).join(sepTitle);
    }

    $bindSettings(set) {
        this.$set = set.tie(this, [
            K.FABK, [K.ONLN, null, x => this.$src.web.toggle(x)],
            [K.PATH, x => x || F.temp()], [K.PRVD, x => Provider[x]],
        ]);
    }

    $buildSources() {
        let nix = new F.Source.Cancel();
        let web = new F.Source(() => new Soup.Session({timeout: 30}), x => x.abort(), this[K.ONLN]);
        this.$src = F.Source.tie(this, {nix, web});
    }

    async load(song, doze, reload, cancel = this.$src.nix.reborn()) {
        if(!song.title) return '';
        let file = T.fopen(this.path(song));
        try {
            if(reload) throw Error('dirty');
            return T.decode((await T.fread(file, cancel))[0]);
        } catch(e) {
            doze();
            if(F.Source.Cancel.expected(e) || !this.$src.web.active) throw e;
            try {
                let ret = await this[K.PRVD].fetch(song, this.$src.web.hub, cancel, this[K.FABK]) || Lyric.NONE;
                T.fwrite(file, ret).catch(T.nop);
                return ret;
            } catch(e1) {
                if(reload) T.fdelete(file).catch(T.nop), F.me().getLogger().warn(`Failed to download lyrics for <${Lyric.term(song)}>`);
                throw e1;
            }
        }
    }

    unload(song) {
        this.path(song)[$_](it => T.exist(it) && T.fwrite(it, Lyric.NONE).catch(T.nop));
    }

    path(song) {
        return `${this[K.PATH]}/${Lyric.term(song, '-', ',', true).replaceAll('/', '／')}.lrc`;
    }
}

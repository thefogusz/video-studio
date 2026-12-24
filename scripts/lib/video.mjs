// What a video file is, and what footage needs before it can be cut or drawn on.
import fs from "node:fs";
import { fail, probe } from "./home.mjs";

// The rate to work at. Phones and screen recorders wander around a nominal rate or leave frames out, so the nominal
// one counts when it is an ordinary rate, and the nearest ordinary rate to the average otherwise. 23.976 and 29.97 stay.
const RATES = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60];
export function workingRate(average, nominal) {
  const near = (x, from) => from.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a), n = near(nominal, RATES);
  return Math.abs(n - nominal) < .01 && nominal >= average - .01 && nominal < average * 1.4 ? n : near(average, RATES.filter(r => r % 1 === 0 || Math.abs(r - average) < .005));
}

// Where a stream ends, in seconds from the start of the file. Its own length where the file says it; a recording made by a
// browser says nothing, and then it is the end of the last packet.
export function endOf(file, stream, start = 0) {
  const from = (+stream.start_time || 0) - start, tag = /^(\d+):(\d+):([\d.]+)$/.exec(stream.tags?.DURATION ?? "");
  if (+stream.duration > 0) return from + +stream.duration;
  if (tag) return tag[1] * 3600 + tag[2] * 60 + +tag[3];
  const list = probe(file, "packet=pts_time,duration_time", ["-select_streams", String(stream.index)]).packets.filter(p => Number.isFinite(+p.pts_time)), late = list.reduce((a, p) => +p.pts_time > +a.pts_time ? p : a, { pts_time: 0 });
  return +late.pts_time - start + (+late.duration_time || (list.length > 1 ? (+late.pts_time - +list[0].pts_time) / (list.length - 1) : 0));
}

// seconds: how long the file plays. end: where its picture ends (sound often goes on a little longer).
// fps: the rate to work at. rate: what the file itself has on average.
export function videoInfo(file) {
  if (!fs.existsSync(file)) fail(`no such file: ${file}`);
  const p = probe(file, "stream=index,codec_type,codec_name,pix_fmt,channels,width,height,avg_frame_rate,r_frame_rate,color_transfer,color_primaries,color_space,start_time,duration:stream_tags=DURATION:stream_disposition=attached_pic:stream_side_data=rotation:format=duration,start_time");
  const v = p.streams.find(s => s.codec_type === "video" && !s.disposition?.attached_pic), a = p.streams.find(s => s.codec_type === "audio"), rate = s => { const [n, d] = (s ?? "0/1").split("/").map(Number); return d ? n / d : 0; };
  const turned = Math.abs(v?.side_data_list?.find(s => s.rotation !== undefined)?.rotation ?? 0) % 180 === 90;      // phones store a turned picture and a note
  const real = v && rate(v.avg_frame_rate), named = v && rate(v.r_frame_rate), start = +p.format.start_time || 0, end = v && endOf(file, v, start);
  return { seconds: +p.format.duration || Math.max(end ?? 0, a ? endOf(file, a, start) : 0), end, sound: !!a, codec: a?.codec_name, channels: a?.channels ?? 0, picture: !!v, width: v && (turned ? v.height : v.width), height: v && (turned ? v.width : v.height),
    fps: v && workingRate(real, named), rate: real, steady: !v || Math.abs(real - named) < .01,
    alpha: /yuva|rgba|argb|bgra|gbrap/.test(v?.pix_fmt ?? ""), hdr: /smpte2084|arib-std-b67/.test(v?.color_transfer ?? "") ? v : null };
}

// Ordinary video keeps its colours in blocks of 2x2 pixels: a picture with an odd side (a recorded window) loses a row.
export const even = ({ width, height }) => width % 2 || height % 2 ? "crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0," : "";

// HDR phone footage (HLG or PQ) to ordinary BT.709. Paper white in HDR is 203 nits: everything up to 60 % of it keeps its
// exact colour and the light above rolls off. The common "hable, npl=100" recipe turned a C04040 red into 9D3433.
export const sdr = ({ hdr }) => hdr ? `zscale=tin=${hdr.color_transfer}:pin=${hdr.color_primaries}:min=${hdr.color_space}:rin=tv:t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.6:desat=0:peak=4.93,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,` : "";

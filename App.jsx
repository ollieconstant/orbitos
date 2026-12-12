import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import Globe from './Globe.jsx'
import MapView2D from './MapView2D.jsx'
import Sidebar from './Sidebar.jsx'
import AuthModal from './AuthModal.jsx'
import { fetchAllTLEs } from './tleService.js'
import { useAuth } from './useAuth.js'
import { supabase } from './supabaseClient.js'
import { loadWatchlist, watch, unwatch, setThreshold, watchLimit, THRESHOLDS } from './watchlist.js'
import { loadPlan, openBillingPortal } from './payments.js'
import { findPasses, compass } from './passes.js'
import { loadStation, saveStation, deleteStation } from './stations.js'
import { whenUTC, untilText, durText } from './timefmt.js'
import MySatellites from './MySatellites.jsx'
import PassPlanner from './PassPlanner.jsx'
import { Logo } from './site.jsx'
import { ToolsMenu, TimeBar, OverheadPanel, InsightsPanel } from './Tools.jsx'
import { useSimClock } from './simclock.js'
import { orbitInfo, speedAt, sunPosition, isSunlit } from './astro.js'
import { C, SANS, MONO, CAT, catOf } from './theme.js'

// Parsing a TLE is the slow part, so do it once per satellite and reuse it
const SATRECS = new Map()
function getSatrec(sat) {
  if (!window.satellite || !sat?.tle1 || !sat?.tle2) return null
  let satrec = SATRECS.get(sat.id)
  if (!satrec || satrec._tle !== sat.tle1) {
    satrec = window.satellite.twoline2satrec(sat.tle1, sat.tle2)
    satrec._tle = sat.tle1
    SATRECS.set(sat.id, satrec)
  }
  return satrec
}
function propagate(sat, now) {
  try {
    const satrec = getSatrec(sat)
    if (!satrec) return null
    const date   = new Date(now)
    const pv     = window.satellite.propagate(satrec, date)
    if (!pv || !pv.position) return null
    const gmst   = window.satellite.gstime(date)
    const geo    = window.satellite.eciToGeodetic(pv.position, gmst)
    return {
      lat: window.satellite.degreesLat(geo.latitude),
      lon: window.satellite.degreesLong(geo.longitude),
      alt: geo.height,
    }
  } catch (e) { return null }
}

// The selected satellite's path: one full orbit ahead of now, plus a short stretch behind it
function orbitTrack(sat, now = Date.now()) {
  const n = parseFloat((sat?.tle2 || '').slice(52, 63)) // revs per day
  if (!n || !window.satellite) return null
  const periodMs = 864e5 / n
  const steps = 240, from = now - periodMs * 0.15, to = now + periodMs
  const pts = []
  for (let i = 0; i <= steps; i++) {
    const t = from + (to - from) * i / steps
    const p = propagate(sat, t)
    if (p) pts.push({ ...p, past: t < now })
  }
  return pts.length > 1 ? pts : null
}

const regime = alt => alt == null ? '—' : alt < 2000 ? 'LEO' : Math.abs(alt - 35786) < 600 ? 'GEO' : alt < 35286 ? 'MEO' : 'HEO'
const fmtTca = iso => {
  const t = new Date(iso), mins = Math.round((t - Date.now()) / 60000)
  const rel = mins <= 0 ? 'now' : mins < 60 ? `in ${mins} min` : `in ${Math.floor(mins / 60)} h ${mins % 60} min`
  return `${t.toISOString().slice(11, 16)} UTC · ${rel}`
}
const fmtLat = v => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? 'N' : 'S'}`
const fmtLon = v => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? 'E' : 'W'}`

const CSS = `
.oa{position:fixed;inset:0;display:flex;flex-direction:column;background:${C.bg};color:${C.fg};font-family:${SANS};overflow:hidden;-webkit-font-smoothing:antialiased}
.oa *{box-sizing:border-box}
.oa a{color:inherit;text-decoration:none}
.oa-mono{font-family:${MONO};font-size:10.5px;letter-spacing:.14em;text-transform:uppercase}
.oa-dim{color:${C.dim}}.oa-mut{color:${C.mut}}

/* top bar */
.oa-top{height:52px;flex-shrink:0;display:flex;align-items:center;gap:18px;padding:0 14px 0 18px;border-bottom:1px solid ${C.line};background:${C.bg};position:relative;z-index:20}
.oa-logo{display:flex;align-items:center;gap:10px;font-weight:600;letter-spacing:.32em;font-size:12px}
.oa-sep{width:1px;height:20px;background:${C.line2}}
.oa-seg{display:flex;border:1px solid ${C.line2}}
.oa-seg button{height:30px;padding:0 14px;background:transparent;border:0;color:${C.mut};cursor:pointer;font-family:${MONO};font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;transition:background .15s,color .15s}
.oa-seg button+button{border-left:1px solid ${C.line2}}
.oa-seg button:hover{color:${C.fg}}
.oa-seg button.on{background:${C.fg};color:${C.bg}}
.oa-right{margin-left:auto;display:flex;align-items:center;gap:16px}
.oa-stat{display:flex;gap:8px;align-items:center;color:${C.dim};white-space:nowrap}
.oa-stat b{color:${C.fg};font-weight:400}
.oa-live{width:6px;height:6px;border-radius:50%;background:${C.live};animation:oaPulse 2s infinite}
@keyframes oaPulse{0%{box-shadow:0 0 0 0 rgba(125,211,252,.55)}70%{box-shadow:0 0 0 8px rgba(125,211,252,0)}100%{box-shadow:0 0 0 0 rgba(125,211,252,0)}}
.oa-risk{display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;color:${C.sig};border:1px solid rgba(255,90,31,.45);background:rgba(255,90,31,.06)}
.oa-risk i{width:6px;height:6px;background:${C.sig};display:block}
.oa-btn{height:32px;padding:0 14px;display:inline-flex;align-items:center;gap:8px;border:1px solid ${C.fg};background:transparent;color:${C.fg};cursor:pointer;font-family:${MONO};font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;white-space:nowrap;transition:background .15s,color .15s,border-color .15s}
.oa-btn.pri{background:${C.fg};color:${C.bg}}.oa-btn.pri:hover{background:transparent;color:${C.fg}}
.oa-btn.sec{border-color:${C.line2}}.oa-btn.sec:hover{border-color:${C.fg}}
.oa-btn:disabled{opacity:.4;cursor:default}
.oa-btn.user{border-color:rgba(125,211,252,.4);color:${C.live}}
.oa-listbtn{display:none}

/* body */
.oa-body{flex:1;display:flex;min-height:0;position:relative}
.oa-view{flex:1;position:relative;overflow:hidden;background:${C.bg}}
.oa-corner{position:absolute;width:16px;height:16px;border:0 solid ${C.line2};pointer-events:none;z-index:5}
.oa-hud{position:absolute;pointer-events:none;z-index:5;line-height:1.9}
.oa-hud b{font-weight:400;color:${C.mut}}

/* loading */
.oa-load{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;background:${C.bg}}
.oa-load svg{color:${C.fg};animation:oaSpin 6s linear infinite}
@keyframes oaSpin{to{transform:rotate(360deg)}}
.oa-bar{width:220px;height:1px;background:${C.line2};overflow:hidden;position:relative}
.oa-bar::after{content:'';position:absolute;top:0;left:-30%;width:30%;height:1px;background:${C.fg};animation:oaRun 1.4s ease-in-out infinite}
@keyframes oaRun{to{left:100%}}

/* selected panel */
.oa-panel{position:absolute;top:16px;right:16px;width:300px;background:rgba(10,11,13,.94);border:1px solid ${C.line2};backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);z-index:10}
.oa-panel-hd{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid ${C.line}}
.oa-x{background:none;border:0;color:${C.mut};cursor:pointer;font-size:18px;line-height:1;padding:0 2px}.oa-x:hover{color:${C.fg}}
.oa-panel h2{font-size:22px;font-weight:500;letter-spacing:-.025em;margin:0;line-height:1.15;padding:18px 16px 6px;word-break:break-word}
.oa-cat{display:flex;align-items:center;gap:8px;padding:0 16px 18px}
.oa-cat i{width:7px;height:7px;display:block}
.oa-cells{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid ${C.line}}
.oa-cell{padding:14px 16px;border-bottom:1px solid ${C.line}}
.oa-cell:nth-child(odd){border-right:1px solid ${C.line}}
.oa-cell .v{font-size:17px;letter-spacing:-.01em;margin-top:6px;font-variant-numeric:tabular-nums}
.oa-cell.full{grid-column:1/-1;border-right:0}
.oa-status{display:flex;align-items:center;gap:8px;margin-top:8px;font-family:${MONO};font-size:11px;letter-spacing:.12em}
.oa-panel .oa-btn{margin:14px 16px 16px;width:calc(100% - 32px);justify-content:center}
.oa-watch{padding:14px 16px 16px;border-top:1px solid ${C.line}}
.oa-watch .oa-btn{margin:0;width:100%}
.oa-watch-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}
.oa-watch-on{display:flex;align-items:center;gap:8px;color:${C.watch}}
.oa-watch-on i{width:6px;height:6px;background:${C.watch};display:block}
.oa-th{display:flex;border:1px solid ${C.line2}}
.oa-th button{height:26px;padding:0 10px;white-space:nowrap;text-transform:uppercase;background:transparent;border:0;color:${C.mut};cursor:pointer;font-family:${MONO};font-size:10px;letter-spacing:.08em}
.oa-th button+button{border-left:1px solid ${C.line2}}
.oa-th button.on{background:${C.fg};color:${C.bg}}
.oa-note{margin-top:10px;font-size:12.5px;line-height:1.5;color:${C.mut}}

/* sidebar */
.oa-side{width:304px;flex-shrink:0;display:flex;flex-direction:column;background:${C.bg};border-right:1px solid ${C.line};min-height:0;z-index:15}
.oa-side-hd{padding:16px 16px 12px;border-bottom:1px solid ${C.line}}
.oa-side-row{display:flex;justify-content:space-between;align-items:baseline}
.oa-search{position:relative;margin-top:12px}
.oa-search input{width:100%;height:36px;background:${C.bg2};border:1px solid ${C.line2};padding:0 12px 0 32px;color:${C.fg};font-family:${MONO};font-size:12px;outline:none;border-radius:0}
.oa-search input::placeholder{color:${C.dim};letter-spacing:.08em}
.oa-search input:focus{border-color:${C.fg}}
.oa-search svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:${C.dim}}
.oa-cats{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid ${C.line}}
.oa-chip{display:flex;align-items:center;gap:8px;padding:9px 16px;background:none;border:0;border-bottom:1px solid ${C.line};color:${C.mut};cursor:pointer;text-align:left;font-family:${MONO};font-size:10px;letter-spacing:.1em;text-transform:uppercase;transition:color .15s,opacity .15s}
.oa-chip:nth-child(odd){border-right:1px solid ${C.line}}
.oa-chip:nth-last-child(-n+2){border-bottom:0}
.oa-chip:hover{color:${C.fg}}
.oa-chip i{width:7px;height:7px;display:block;flex-shrink:0}
.oa-chip span{margin-left:auto;color:${C.dim}}
.oa-chip.off{opacity:.35}
.oa-list{flex:1;overflow-y:auto;min-height:0}
.oa-list::-webkit-scrollbar{width:4px}.oa-list::-webkit-scrollbar-thumb{background:${C.line2}}
.oa-row{display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:1px solid rgba(255,255,255,.04);border-left:2px solid transparent;cursor:pointer;transition:background .12s}
.oa-row:hover{background:${C.bg2}}
.oa-row.sel{background:${C.bg3};border-left-color:${C.fg}}
.oa-row.risk{border-left-color:${C.sig}}
.oa-row i{width:6px;height:6px;display:block;flex-shrink:0}
.oa-row .nm{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.oa-row .sub{margin-top:3px;font-size:10px}
.oa-tag{margin-left:auto;flex-shrink:0;color:${C.sig};border:1px solid rgba(255,90,31,.45);padding:2px 6px;font-size:9.5px}
.oa-more{padding:14px 16px;text-align:center}
/* help, tip */
.oa-help{width:32px;padding:0;justify-content:center;font-size:13px}
.oa-help-pop{position:absolute;top:16px;left:16px;width:340px;max-width:calc(100% - 32px);background:rgba(10,11,13,.96);border:1px solid ${C.line2};z-index:12}
.oa-key{display:flex;align-items:center;gap:10px;font-size:13.5px;color:${C.mut};margin-bottom:9px}
.oa-key i{width:8px;height:8px;display:block;flex-shrink:0}
.oa-help-list{margin:0;padding:6px 16px 16px 32px;font-size:13.5px;line-height:1.55;color:${C.mut}}
.oa-help-list li{margin:6px 0}.oa-help-list b{color:${C.fg};font-weight:500}
.oa-tip{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);display:flex;gap:14px;align-items:flex-start;max-width:min(560px,calc(100% - 32px));padding:12px 14px 12px 16px;background:rgba(10,11,13,.96);border:1px solid ${C.line2};font-size:13.5px;line-height:1.5;color:${C.mut};z-index:9}
.oa-tip b{color:${C.fg};font-weight:500}
/* my satellites */
.oa-link{background:none;border:0;padding:0;color:${C.fg};cursor:pointer;font-size:10px;text-decoration:underline;text-underline-offset:3px;text-align:left}
.oa-link:disabled{color:${C.dim};cursor:default}
.oa-gs{padding:14px 16px 16px;border-bottom:1px solid ${C.line}}
.oa-gs-hd{display:flex;justify-content:space-between;align-items:center}
.oa-gs-name{font-size:16px;margin-top:10px}
.oa-form{display:flex;flex-direction:column;gap:10px;margin-top:12px}
.oa-form label{display:flex;flex-direction:column;gap:5px}
.oa-form label span{font-family:${MONO};font-size:9.5px;letter-spacing:.14em;text-transform:uppercase;color:${C.dim}}
.oa-form input{height:34px;background:${C.bg2};border:1px solid ${C.line2};color:${C.fg};padding:0 10px;font-family:${SANS};font-size:14px;outline:none;border-radius:0;width:100%}
.oa-form input:focus{border-color:${C.fg}}
.oa-form-2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.oa-my{padding:13px 16px 14px;border-bottom:1px solid ${C.line};border-left:2px solid ${C.watch}}
.oa-my.sel{background:${C.bg3}}
.oa-my-top{display:flex;justify-content:space-between;align-items:center;gap:10px}
.oa-my-name{background:none;border:0;padding:0;color:${C.fg};font:inherit;font-size:15px;cursor:pointer;text-align:left}
.oa-my-name:hover{text-decoration:underline;text-underline-offset:3px}
.oa-my-row{display:grid;grid-template-columns:88px 1fr;gap:8px;margin-top:9px;font-size:12.5px;line-height:1.45;color:${C.mut}}
.oa-my-row>.oa-mono{font-size:9.5px;padding-top:2px}
.oa-live-t{color:${C.live};font-weight:500}
/* pass planner */
.oa-planner-wrap{position:absolute;top:16px;left:16px;bottom:16px;z-index:11;display:flex;pointer-events:none}
.oa-planner{pointer-events:auto;display:flex;flex-direction:column;width:100%;max-height:100%;background:rgba(10,11,13,.97);border:1px solid ${C.line2}}
.oa-planner-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px 16px;border-bottom:1px solid ${C.line}}
.oa-select{height:30px;background:${C.bg2};border:1px solid ${C.line2};color:${C.fg};font-family:${MONO};font-size:10.5px;letter-spacing:.06em;padding:0 8px;border-radius:0}
.oa-planner-body{overflow:auto;flex:1;min-height:120px}
.oa-table{width:100%;border-collapse:collapse;font-size:13px}
.oa-table th{position:sticky;top:0;background:${C.bg2};text-align:left;font-family:${MONO};font-size:9.5px;font-weight:400;letter-spacing:.14em;text-transform:uppercase;color:${C.dim};padding:10px 12px;border-bottom:1px solid ${C.line}}
.oa-table td{padding:10px 12px;border-bottom:1px solid ${C.line};white-space:nowrap;color:${C.fg}}
.oa-table tr{cursor:pointer}.oa-table tbody tr:hover{background:${C.bg3}}
.oa-table tr.now td:first-child{box-shadow:inset 2px 0 0 ${C.live}}
.oa-el{display:inline-block;min-width:34px;font-variant-numeric:tabular-nums}
.oa-el.mid{color:#e7d58a}.oa-el.hi{color:${C.watch}}
.oa-planner-ft{padding:10px 16px;border-top:1px solid ${C.line};font-size:9.5px}
/* sidebar tabs */
.oa-tabs{display:grid;grid-template-columns:1fr 1.25fr 1fr;border-bottom:1px solid ${C.line};flex-shrink:0}
.oa-tabs button{height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:0 4px;background:none;border:0;border-bottom:2px solid transparent;color:${C.mut};cursor:pointer;font-family:${MONO};font-size:10.5px;letter-spacing:.14em;text-transform:uppercase}
.oa-tabs button+button{border-left:1px solid ${C.line}}
.oa-tabs button:hover{color:${C.fg}}
.oa-tabs button.on{color:${C.fg};border-bottom-color:${C.fg}}
.oa-tabs .n{color:${C.dim};font-size:10px;letter-spacing:.06em}
.oa-tabs .n.hot{color:${C.sig}}
/* conjunctions tab */
.oa-cj-bar{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid ${C.line};flex-shrink:0}
.oa-cj{padding:12px 16px 13px;border-bottom:1px solid ${C.line};border-left:2px solid transparent}
.oa-cj.sel{background:${C.bg3};border-left-color:${C.fg}}
.oa-cj.crit{border-left-color:${C.sig}}
.oa-cj-top{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:6px}
.oa-cj-d{font-size:19px;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.oa-cj-d.crit{color:${C.sig}}
.oa-cj-names{font-size:13.5px;line-height:1.45}
.oa-cj-names button{background:none;border:0;padding:0;color:${C.fg};font:inherit;cursor:pointer;text-align:left}
.oa-cj-names button:hover{text-decoration:underline;text-underline-offset:3px}
.oa-cj-names button:disabled{color:${C.mut};cursor:default;text-decoration:none}
.oa-cj-names .x{color:${C.dim};margin:0 6px}
.oa-cj-sub{margin-top:5px;font-size:10px}
.oa-empty{padding:28px 16px;font-size:14px;line-height:1.6;color:${C.mut}}
.oa-empty .oa-btn{margin-top:16px;width:100%;justify-content:center}
.oa-scrim{display:none}
.oa-credit{position:absolute;left:14px;z-index:5;font-size:9.5px;color:${C.dim};opacity:.8}
.oa-credit:hover{color:${C.mut}}

/* sidebar hide/show */
.oa-side{transition:width .22s ease,border-color .22s}
.oa-side>*{min-width:304px}
.oa-side.collapsed{width:0;border-right-width:0;overflow:hidden}
.oa-sidebtn{width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;background:transparent;border:1px solid ${C.line2};color:${C.mut};cursor:pointer;padding:0;margin-left:-4px}
.oa-sidebtn:hover,.oa-sidebtn.on{color:${C.fg}}
.oa-sidebtn:hover{border-color:${C.fg}}
/* tools menu */
.oa-tools{position:relative}
.oa-btn.act{border-color:${C.fg}}
.oa-menu{position:absolute;top:40px;left:0;width:320px;background:rgba(10,11,13,.98);border:1px solid ${C.line2};padding:6px 0;z-index:40;box-shadow:0 12px 40px rgba(0,0,0,.5)}
.oa-menu-it{display:flex;flex-direction:column;gap:3px;width:100%;padding:10px 16px;background:none;border:0;border-left:2px solid transparent;text-align:left;cursor:pointer;color:${C.fg}}
.oa-menu-it:hover{background:${C.bg3}}
.oa-menu-it.on{border-left-color:${C.live}}
.oa-menu-it:disabled{opacity:.45;cursor:default}
.oa-menu-t{display:flex;align-items:center;justify-content:space-between;font-size:14px}
.oa-menu-t kbd{font-family:${MONO};font-size:10px;color:${C.dim};border:1px solid ${C.line2};padding:1px 6px}
.oa-menu-d{font-size:12px;color:${C.mut};line-height:1.4}
.oa-menu-sep{height:1px;background:${C.line};margin:6px 0}
/* simulated-time pill */
.oa-sim{display:flex;align-items:center;gap:10px;height:30px;padding:0 4px 0 10px;color:${C.station};border:1px solid rgba(255,210,122,.45);background:rgba(255,210,122,.06);cursor:pointer;font-variant-numeric:tabular-nums}
.oa-sim-live{padding:3px 8px;background:${C.station};color:${C.bg}}
.oa-seg .short{display:none}
/* time machine */
.oa-time-wrap{position:absolute;left:16px;bottom:16px;z-index:11;display:flex;justify-content:center;pointer-events:none}
.oa-time{pointer-events:auto;width:100%;max-width:720px;background:rgba(10,11,13,.97);border:1px solid ${C.line2};padding:14px 16px 16px}
.oa-time-top{display:flex;justify-content:space-between;gap:12px;margin-bottom:12px}
.oa-time-clock{font-size:28px;letter-spacing:-.02em;font-variant-numeric:tabular-nums;margin:4px 0 2px}
.oa-time-clock span{font-family:${MONO};font-size:11px;letter-spacing:.14em;color:${C.dim}}
.oa-time-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.oa-time-row .oa-th button{height:30px}
.oa-time-go{display:flex;gap:6px}
.oa-time-go input{height:30px;background:${C.bg2};border:1px solid ${C.line2};color:${C.fg};padding:0 8px;font-family:${MONO};font-size:11px;border-radius:0;color-scheme:dark}
.oa-time-go .oa-btn,.oa-time-row>.oa-btn{height:30px}
.oa-time-row>.oa-btn:last-child{margin-left:auto}
/* overhead + insights */
.oa-check{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px;color:${C.mut};cursor:pointer}
.oa-check input{accent-color:${C.watch}}
.oa-dot{display:inline-block;width:6px;height:6px;margin-right:8px;vertical-align:middle}
.oa-ins-big{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid ${C.line};margin:12px 0 6px}
.oa-ins-big>div{padding:12px;display:flex;flex-direction:column;gap:6px}
.oa-ins-big>div+div{border-left:1px solid ${C.line}}
.oa-ins-big b{font-size:22px;font-weight:500;letter-spacing:-.02em}
.oa-ins-big .oa-mono{font-size:9.5px}
.oa-planner h4{margin:18px 0 8px;font-weight:400;font-size:9.5px}
.oa-bar-row{display:grid;grid-template-columns:130px 1fr 56px;gap:10px;align-items:center;font-size:12.5px;color:${C.mut};margin:5px 0}
.oa-bar-t{height:8px;background:${C.bg3};position:relative}
.oa-bar-t i{position:absolute;left:0;top:0;bottom:0;display:block;opacity:.85}
.oa-bar-n{text-align:right;font-variant-numeric:tabular-nums;color:${C.fg}}
.oa-panel{max-height:calc(100% - 32px);overflow-y:auto}
.oa-panel::-webkit-scrollbar{width:4px}.oa-panel::-webkit-scrollbar-thumb{background:${C.line2}}

@media (max-width:900px){
  .oa-stat.hide-md{display:none}
}
@media (max-width:760px){
  .oa-top{gap:7px;padding:0 8px}
  .oa-logo span,.oa-sep,.oa-stat,.oa-btn.sec.hide-sm{display:none}
  .oa-listbtn{display:inline-flex}
  .oa-side{position:absolute;left:0;top:0;bottom:0;width:min(86vw,320px);transform:translateX(-100%);transition:transform .25s;z-index:30}
  .oa-side.open{transform:none}
  .oa-scrim{display:block;position:absolute;inset:0;background:rgba(0,0,0,.55);z-index:25}
  .oa-panel{left:12px;right:12px;top:auto;bottom:12px;width:auto}
  .oa-risk span{display:none}
  .oa-hud{display:none}
  .oa-planner-wrap{left:8px !important;right:8px !important;top:8px;bottom:8px}
  .oa-help-pop{left:8px;right:8px;width:auto}
  .oa-help{display:none}
  .oa-sidebtn{display:none}
  .oa-side.collapsed{width:min(86vw,320px);overflow:visible}
  .oa-side>*{min-width:0}
  .oa-time-wrap{left:8px !important;right:8px !important;bottom:8px}
  .oa-panel{bottom:calc(var(--tbh) + 12px)}
  .oa-seg .full,.oa-sim .sec,.oa-menu-t kbd,.oa-menu-it.desk{display:none}
  .oa-seg .short{display:inline}
  .oa-logo{display:none}
  .oa-right{gap:8px}
  .oa-sim{padding:0 8px}
  .oa-seg button{padding:0 10px}
  .oa-tools .oa-btn{padding:0 10px}
  .oa-time-clock{font-size:22px}
  .oa-menu{position:fixed;left:8px;right:8px;top:56px;width:auto}
  .oa-sim{padding-left:8px}
  .oa-sim-live{display:none}
}
`

export default function App() {
  const { user } = useAuth()
  const [plan,       setPlan]       = useState('free')
  const [planNote,   setPlanNote]   = useState(null)
  const isPro = plan === 'pro'
  const WATCH_LIMIT = watchLimit(plan)

  // The user's plan comes from the profiles table, which the Stripe webhook keeps up to date
  useEffect(() => {
    if (!user) { setPlan('free'); return }
    let alive = true, tries = 0
    const upgraded = new URLSearchParams(window.location.search).has('upgraded')
    if (upgraded) setPlanNote('Activating Pro…')
    const check = () => loadPlan(user.id).then(p => {
      if (!alive) return
      setPlan(p.plan || 'free')
      if (upgraded) {
        if (p.plan === 'pro') { setPlanNote('Welcome to Pro'); setTimeout(() => alive && setPlanNote(null), 6000); window.history.replaceState(null, '', '/app') }
        else if (++tries < 10) setTimeout(check, 3000) // Stripe's webhook can take a few seconds
        else setPlanNote('Payment received. Pro will appear within a minute or two; refresh to check.')
      }
    })
    check()
    return () => { alive = false }
  }, [user])
  const manageBilling = () => openBillingPortal().catch(e => setPlanNote(e.message))
  const [view,       setView]       = useState('3d')
  const [satellites, setSatellites] = useState([])
  const [positions,  setPositions]  = useState({})
  const [selected,   setSelected]   = useState(null)
  const [risks,      setRisks]      = useState([])
  const [screened,   setScreened]   = useState(false)
  const [conjCount,  setConjCount]  = useState(0)
  const [authProblem, setAuthProblem] = useState(null)
  const [sideTab,    setSideTab]    = useState('cat')
  const [station,    setStation]    = useState(null)
  const [passes,     setPasses]     = useState({})
  const [passesLoading, setPassesLoading] = useState(false)
  // One panel at a time on the left of the map: help, pass planner, overhead, insights
  const [leftPanel,  setLeftPanel]  = useState(null)
  const plannerOpen = leftPanel === 'planner', helpOpen = leftPanel === 'help'
  const setPlannerOpen = v => setLeftPanel(p => v ? 'planner' : p === 'planner' ? null : p)
  const setHelpOpen = v => setLeftPanel(p => (typeof v === 'function' ? v(p === 'help') : v) ? 'help' : p === 'help' ? null : p)
  const togglePanel = name => setLeftPanel(p => p === name ? null : name)
  const [timeOpen,   setTimeOpen]   = useState(false)
  // Height of the time machine bar, so panels on the left stop above it
  const [timeH, setTimeH] = useState(0)
  const timeRO = useRef(null)
  const timeRefCb = useCallback(el => {
    timeRO.current?.disconnect(); timeRO.current = null
    if (!el) { setTimeH(0); return }
    timeRO.current = new ResizeObserver(() => setTimeH(el.offsetHeight))
    timeRO.current.observe(el); setTimeH(el.offsetHeight)
  }, [])
  const clock = useSimClock()
  const [simNow,     setSimNow]     = useState(() => Date.now())
  // Hide the sidebar to give the map the full width; remembered on this device
  const [sideHidden, setSideHidden] = useState(() => { try { return localStorage.getItem('orbitos_side') === 'hidden' } catch { return false } })
  const toggleSide = useCallback(() => setSideHidden(h => { try { localStorage.setItem('orbitos_side', h ? 'shown' : 'hidden') } catch {} return !h }), [])
  const [plannerHours, setPlannerHours] = useState(24)
  const [tip,        setTip]        = useState(() => { try { return !localStorage.getItem('orbitos_tip_seen') } catch { return false } })
  const hideTip = () => { setTip(false); try { localStorage.setItem('orbitos_tip_seen', '1') } catch {} }
  const [loading,    setLoading]    = useState(true)
  const [loadMsg,    setLoadMsg]    = useState('Connecting to catalogue')
  const [showAuth,   setShowAuth]   = useState(false)
  const [watched,    setWatched]    = useState([])
  const [watchBusy,  setWatchBusy]  = useState(false)
  const [watchErr,   setWatchErr]   = useState(null)
  const [satReady,   setSatReady]   = useState(false)
  const [hidden,     setHidden]     = useState(() => new Set())
  const [listOpen,   setListOpen]   = useState(false)

  useEffect(() => {
    const check = () => window.satellite ? setSatReady(true) : setTimeout(check, 300)
    check()
  }, [])

  useEffect(() => {
    fetchAllTLEs({
      onProgress: (p) => {
        if (p.status === 'fetching') setLoadMsg('Fetching ' + p.group)
        if (p.status === 'done')    setLoadMsg('Loaded ' + p.group)
      },
    }).then((r) => { setSatellites(r.satellites); setLoading(false) })
  }, [])

  // Positions at the clock's time. Live: every 5 s. Time machine running: as often as the device can
  // manage (working out ~17,000 orbits takes a moment). Paused: once.
  const clockNow = clock.now, clockLive = clock.live, clockRate = clock.rate
  useEffect(() => {
    if (!satReady || !satellites.length) return
    let timer = null, alive = true
    const run = () => {
      const t0 = performance.now(), now = clockNow()
      const pos  = {}
      satellites.forEach(s => { const p = propagate(s, now); if (p) pos[s.id] = p })
      if (!alive) return
      setPositions(pos); setSimNow(now)
      const took = performance.now() - t0
      if (clockLive) timer = setTimeout(run, 5000)
      else if (clockRate !== 0) timer = setTimeout(run, Math.min(2000, Math.max(250, took * 3)))
    }
    run()
    return () => { alive = false; clearTimeout(timer) }
  }, [satReady, satellites, clockNow, clockLive, clockRate])

  // Close approaches come from the server-side screening run (screen.py), refreshed every 5 minutes.
  // Signed-in users get the full list; signed-out visitors only get the count.
  useEffect(() => {
    let alive = true
    const load = async () => {
      const token = supabase ? (await supabase.auth.getSession()).data?.session?.access_token : null
      return fetch('/api/conjunctions', token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(j => {
        if (!alive) return
        setConjCount(j.signedIn === false ? (j.count || 0) : (j.conjunctions || []).length)
        setAuthProblem(token && j.signedIn === false ? (j.authError || 'unknown') : null)
        setRisks((j.conjunctions || []).map(c => ({
          id1: c.sat1_norad_id, id2: c.sat2_norad_id, sat1: c.sat1_name, sat2: c.sat2_name,
          distanceKm: Number(c.distance_km).toFixed(2), severity: c.severity, tca: c.tca_estimate,
        })))
        setScreened(true)
      })
      .catch(() => {})
    }
    load()
    const iv = setInterval(load, 5 * 60 * 1000)
    return () => { alive = false; clearInterval(iv) }
  }, [user])

  // Watchlist for the signed-in user
  const refreshWatch = useCallback(() => { if (user) loadWatchlist(user.id).then(setWatched); else setWatched([]) }, [user])
  useEffect(() => { refreshWatch() }, [refreshWatch])
  const watchedIds = useMemo(() => new Set(watched.map(w => w.satellite_id)), [watched])
  const doWatch = async (fn) => {
    setWatchBusy(true); setWatchErr(null)
    const { error } = await fn()
    if (error) setWatchErr(error)
    await loadWatchlist(user.id).then(setWatched)
    setWatchBusy(false)
  }

  // Ground station and passes of watched satellites over it
  useEffect(() => { if (user) loadStation(user.id).then(setStation); else { setStation(null); setPlannerOpen(false) } }, [user])
  const saveMyStation = async st => {
    const { error } = await saveStation(user.id, st)
    if (error) return error
    setStation(await loadStation(user.id))
    return null
  }
  const removeMyStation = async () => { await deleteStation(user.id); setStation(null); setPlannerOpen(false) }

  const watchedKey = watched.map(w => w.satellite_id).join(',')
  useEffect(() => {
    if (!station || !watched.length || !satReady || !satellites.length) { setPasses({}); return }
    let alive = true
    const run = async () => {
      setPassesLoading(true)
      const out = {}
      for (const w of watched) {
        const rec = getSatrec(satellites.find(x => x.id === w.satellite_id))
        if (rec) { try { out[w.satellite_id] = findPasses(rec, station, { hours: plannerHours }) } catch {} }
        await new Promise(r => setTimeout(r, 0)) // keep the page responsive between satellites
        if (!alive) return
      }
      setPasses(out); setPassesLoading(false)
    }
    run()
    const iv = setInterval(run, 10 * 60 * 1000)
    return () => { alive = false; clearInterval(iv) }
  }, [station, watchedKey, satReady, satellites, plannerHours])

  const riskIds = useMemo(() => new Set(risks.flatMap(r => [r.id1, r.id2])), [risks])

  const sats = useMemo(() => satellites.map(s => ({
    ...s,
    cat:      CAT[s.cat] ? s.cat : 'unknown',
    position: positions[s.id] || null,
    risk:     riskIds.has(s.id),
    watched:  watchedIds.has(s.id),
    color:    catOf(s.cat).color,
  })), [satellites, positions, riskIds, watchedIds])

  const shown = useMemo(() => hidden.size ? sats.filter(s => !hidden.has(s.cat)) : sats, [sats, hidden])

  // Keep the selected panel in sync with fresh positions
  const sel = selected ? sats.find(s => s.id === selected.id) || selected : null

  // Recompute the selected satellite's path when the selection changes, then once a minute
  // The selected satellite's path around the clock's time (follows the time machine)
  const selId = sel?.id, selTle = sel?.tle1
  const track = useMemo(() => {
    if (!selId || !satReady) return null
    return orbitTrack(satellites.find(x => x.id === selId), simNow)
  }, [selId, selTle, satReady, simNow])
  const selInfo = useMemo(() => sel?.tle1 ? orbitInfo(sel.tle1, sel.tle2) : null, [selId, selTle])
  const selLit = sel?.position ? isSunlit(sel.position, sunPosition(simNow)) : null

  // Shared links: /app?sat=25544&t=2026-12-12T18:00:00Z opens that satellite at that moment
  const linkDone = useRef(false)
  useEffect(() => {
    if (linkDone.current || !satellites.length) return
    linkDone.current = true
    const q = new URLSearchParams(window.location.search)
    const t = Date.parse(q.get('t') || '')
    if (!isNaN(t)) { clock.jump(t); clock.pause(); setTimeOpen(true) }
    const id = parseInt(q.get('sat') || '', 10)
    if (id) { const s = satellites.find(x => x.id === id); if (s) setSelected(s) }
  }, [satellites])
  const copyLink = async () => {
    const q = new URLSearchParams()
    if (sel) q.set('sat', sel.id)
    if (!clock.live) q.set('t', new Date(simNow).toISOString().slice(0, 19) + 'Z')
    const url = `${window.location.origin}/app${q.toString() ? '?' + q : ''}`
    try { await navigator.clipboard.writeText(url); setPlanNote('Link copied') } catch { setPlanNote(url) }
    setTimeout(() => setPlanNote(n => n === 'Link copied' ? null : n), 2500)
  }

  // Keyboard shortcuts (ignored while typing in a box)
  useEffect(() => {
    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return
      if (e.key === '[') { e.preventDefault(); toggleSide() }
      else if (e.key === 't' || e.key === 'T') setTimeOpen(o => !o)
      else if (e.key === 'l' || e.key === 'L') clock.goLive()
      else if (e.key === ' ' && timeOpen) { e.preventDefault(); clock.toggle() }
      else if (e.key === 'Escape') { if (leftPanel) setLeftPanel(null); else setSelected(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [timeOpen, leftPanel, toggleSide, clock.goLive, clock.toggle])

  // Next pass of the selected satellite over the user's station (any satellite, not just watched ones)
  const [selPass, setSelPass] = useState(null)
  useEffect(() => {
    if (!selId || !station || !satReady) { setSelPass(null); return }
    const rec = getSatrec(satellites.find(x => x.id === selId))
    const run = () => { try { setSelPass(rec ? (findPasses(rec, station, { hours: 48 }).find(p => p.los > Date.now()) || false) : null) } catch { setSelPass(null) } }
    run()
    const iv = setInterval(run, 60000)
    return () => clearInterval(iv)
  }, [selId, selTle, station, satReady])

  const passNames = useMemo(() => Object.fromEntries(watched.map(w => [w.satellite_id, w.satellite_name])), [watched])
  const pickId = id => { const s = sats.find(x => x.id === id); if (s) setSelected(s) }

  const toggleCat = cat => setHidden(h => { const n = new Set(h); n.has(cat) ? n.delete(cat) : n.add(cat); return n })
  const pick = useCallback(s => { setSelected(s); if (s) setListOpen(false) }, [])

  const toolItems = [
    { label: 'Time machine', key: 'T', on: timeOpen, desc: 'Rewind, pause or fast-forward every satellite', onClick: () => setTimeOpen(o => !o) },
    { label: 'Overhead now', on: leftPanel === 'overhead', desc: "What's above you, and what you might see with your eyes", onClick: () => togglePanel('overhead') },
    { label: 'Pass planner', on: plannerOpen, desc: !user ? 'Sign in and add a ground station first' : !station ? 'Add a ground station in Tracked first' : 'When your tracked satellites pass over your station',
      onClick: () => { if (user && station) togglePanel('planner'); else if (!user) setShowAuth(true); else { setSideTab('mine'); setSideHidden(false); setListOpen(true) } } },
    { label: 'Orbit insights', on: leftPanel === 'insights', desc: 'How crowded each orbit is, and how fresh the data is', onClick: () => togglePanel('insights') },
    '-',
    { label: 'Copy link to this view', desc: sel ? `Opens ${sel.name}${clock.live ? '' : ' at this time'}` : clock.live ? 'Select a satellite to include it' : 'Opens the tracker at this time', onClick: copyLink },
    { label: sideHidden ? 'Show sidebar' : 'Hide sidebar', key: '[', desc: 'More room for the map', onClick: toggleSide, desktopOnly: true },
  ]
  const leftOpen = leftPanel && (leftPanel !== 'planner' || station)

  return (
    <div className="oa" style={{ '--tbh': timeOpen ? timeH + 'px' : '0px' }}>
      <style>{CSS}</style>

      {/* Top bar */}
      <header className="oa-top">
        <button className="oa-btn sec oa-listbtn" onClick={() => setListOpen(o => !o)} aria-label="Toggle catalogue" style={{ width: 32, padding: 0, justifyContent: 'center' }}>
          <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.3"><line x1="1" y1="3" x2="13" y2="3" /><line x1="1" y1="7" x2="13" y2="7" /><line x1="1" y1="11" x2="13" y2="11" /></svg></button>
        <button className={'oa-sidebtn' + (sideHidden ? '' : ' on')} onClick={toggleSide} aria-label={sideHidden ? 'Show sidebar' : 'Hide sidebar'} title={(sideHidden ? 'Show' : 'Hide') + ' sidebar  ['} aria-pressed={!sideHidden}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="1.5" y="2.5" width="13" height="11" /><line x1="6" y1="2.5" x2="6" y2="13.5" />{!sideHidden && <rect x="1.5" y="2.5" width="4.5" height="11" fill="currentColor" stroke="none" opacity=".35" />}</svg>
        </button>
        <a href="/" className="oa-logo"><Logo size={20} /><span>ORBITOS</span></a>
        <div className="oa-sep" />
        <div className="oa-seg" role="tablist">
          {[['3d','3D Globe','3D'],['2d','2D Map','2D']].map(([v,l,sh]) => (
            <button key={v} className={view === v ? 'on' : undefined} onClick={() => setView(v)} role="tab" aria-selected={view === v}><span className="full">{l}</span><span className="short">{sh}</span></button>
          ))}
        </div>
        <ToolsMenu items={toolItems} />
        <div className="oa-right">
          {!clock.live && (
            <button className="oa-sim oa-mono" onClick={() => setTimeOpen(true)} title="Showing a simulated time. Click for the time machine.">
              {clock.paused ? '❚❚' : clock.dir < 0 ? '◀' : '▶'}<span className="sec"> {new Date(simNow).toISOString().slice(11, 16)}</span><span className="sec">{new Date(simNow).toISOString().slice(16, 19)} UTC</span>
              <span className="oa-sim-live" role="button" tabIndex={0} onClick={e => { e.stopPropagation(); clock.goLive() }}>Go live</span>
            </button>
          )}
          <div className="oa-stat oa-mono hide-md"><span className="oa-live" style={clock.live ? undefined : { animation: 'none', background: C.dim }} /><b>{sats.length.toLocaleString()}</b> objects</div>
          {conjCount > 0 && (
            <div className="oa-risk oa-mono" style={{ cursor: 'pointer' }} onClick={() => { setSideTab('conj'); setListOpen(true); setSideHidden(false) }}
              title="Show conjunctions"><i />{conjCount}<span>&nbsp;conjunction{conjCount > 1 ? 's' : ''}</span></div>
          )}
          <button className="oa-btn sec oa-help" onClick={() => setHelpOpen(o => !o)} aria-expanded={helpOpen} aria-label="How OrbitOS works" title="How it works">?</button>
          <button className={'oa-btn ' + (user ? 'user' : 'sec hide-sm')} onClick={() => setShowAuth(true)}>
            {user ? user.email.split('@')[0] : 'Sign in'}
          </button>
          {isPro
            ? <button className="oa-btn sec" onClick={manageBilling} title="Change card, billing or cancel">Pro · Manage</button>
            : <a href="/pricing" className="oa-btn pri">Upgrade</a>}
        </div>
      </header>

      {/* Body */}
      <div className="oa-body">
        {listOpen && <div className="oa-scrim" onClick={() => setListOpen(false)} />}
        <Sidebar tab={sideTab} onTab={setSideTab} mineCount={watched.length}
          mine={<MySatellites user={user} onSignIn={() => setShowAuth(true)} watched={watched} byId={new Map(sats.map(s => [s.id, s]))} risks={risks}
            passesBySat={passes} passesLoading={passesLoading} station={station} onSaveStation={saveMyStation} onRemoveStation={removeMyStation}
            onOpenPlanner={() => { setPlannerOpen(true); setListOpen(false) }} onSelect={pick} selectedId={sel?.id}
            onUnwatch={id => doWatch(() => unwatch(user.id, id))} onThreshold={(id, km) => doWatch(() => setThreshold(user.id, id, km))}
            limit={WATCH_LIMIT} isPro={isPro} busy={watchBusy} />} authProblem={authProblem} screened={screened} satellites={sats} risks={risks} conjCount={conjCount} signedIn={!!user} onSignIn={() => setShowAuth(true)} watchedIds={watchedIds} fmtTca={fmtTca} selected={sel} onSelect={pick} isPro={isPro} hidden={hidden} onToggleCat={toggleCat} open={listOpen} collapsed={sideHidden} />

        <main className="oa-view">
          {loading ? (
            <div className="oa-load">
              <Logo size={44} />
                            <div className="oa-bar" />
              <div className="oa-mono oa-dim">{loadMsg}</div>
            </div>
          ) : view === '3d' ? (
            <Globe satellites={shown} selected={sel} onSelectSat={pick} track={track} station={station} />
          ) : (
            <MapView2D satellites={shown} selected={sel} onSelect={pick} track={track} station={station} time={simNow} />
          )}


          {leftOpen && leftPanel !== 'help' && (
            <div className="oa-planner-wrap" style={{ right: sel ? 332 : 16, bottom: timeOpen ? timeH + 28 : 16 }}>
              {leftPanel === 'planner' && <PassPlanner station={station} passesBySat={passes} names={passNames} hours={plannerHours} onHours={setPlannerHours}
                loading={passesLoading} onClose={() => setPlannerOpen(false)} onSelect={pickId} />}
              {leftPanel === 'overhead' && <OverheadPanel sats={sats} station={station} simNow={simNow} onSelect={pick} onClose={() => setLeftPanel(null)} />}
              {leftPanel === 'insights' && <InsightsPanel sats={sats} simNow={simNow} onClose={() => setLeftPanel(null)} />}
            </div>
          )}

          {timeOpen && (
            <div className="oa-time-wrap" ref={timeRefCb} style={{ right: sel ? 332 : 16 }}>
              <TimeBar clock={clock} simNow={simNow} onClose={() => setTimeOpen(false)} />
            </div>
          )}

          {helpOpen && (
            <section className="oa-help-pop" aria-label="How OrbitOS works">
              <div className="oa-panel-hd"><span className="oa-mono oa-mut">How it works</span><button className="oa-x" onClick={() => setHelpOpen(false)} aria-label="Close">×</button></div>
              <div style={{ padding: '14px 16px 6px' }}>
                {[['#ffffff', 'Selected satellite'], [C.watch, 'Satellites you watch'], [C.sig, 'Predicted close approach (under 5 km, next 24 h)'], [C.live, 'Orbit path of the selected satellite'], [C.station, 'Your ground station']].map(([c, t]) => (
                  <div key={t} className="oa-key"><i style={{ background: c }} />{t}</div>
                ))}
              </div>
              <ul className="oa-help-list">
                <li><b>Click</b> any satellite to see where it is and its path.</li>
                <li><b>Watch</b> a satellite to get an email when something is predicted to pass close to it.</li>
                <li><b>Tracked</b> (left) lists your satellites. Add a ground station there to plan passes.</li>
                <li><b>Tools</b> (top) has the time machine, what's overhead, and orbit insights.</li>
                <li>Shortcuts: <b>[</b> hide sidebar · <b>T</b> time machine · <b>Space</b> pause · <b>L</b> back to live.</li>
                <li>Data refreshes every 6 hours. All times are UTC.</li>
              </ul>
            </section>
          )}

          {tip && !loading && !sel && !helpOpen && !timeOpen && (
            <div className="oa-tip" role="status">
              <span>New here? <b>Click any satellite</b> to see its path. <b>Sign in</b> to watch satellites and plan passes over your ground station.</span>
              <button className="oa-x" onClick={hideTip} aria-label="Dismiss tip">×</button>
            </div>
          )}

          {sel && (
            <section className="oa-panel" aria-label="Selected object">
              <div className="oa-panel-hd">
                <span className="oa-mono oa-dim">NORAD {sel.id}</span>
                <button className="oa-x" onClick={() => setSelected(null)} aria-label="Close">×</button>
              </div>
              <h2>{sel.name}</h2>
              <div className="oa-cat oa-mono oa-mut"><i style={{ background: catOf(sel.cat).color }} />{catOf(sel.cat).label}</div>
              {sel.position ? (
                <div className="oa-cells">
                  {[['Latitude', fmtLat(sel.position.lat)], ['Longitude', fmtLon(sel.position.lon)], ['Altitude', Math.round(sel.position.alt).toLocaleString() + ' km'], ['Regime', regime(sel.position.alt)],
                    ...(selInfo ? [['Speed', `${speedAt(selInfo, sel.position.alt).toFixed(2)} km/s`], ['One orbit', selInfo.periodMin < 600 ? `${selInfo.periodMin.toFixed(1)} min` : `${(selInfo.periodMin / 60).toFixed(1)} h`],
                      ['Inclination', `${selInfo.inclination.toFixed(1)}°`], ['Sunlight', selLit ? 'In sunlight' : "In Earth's shadow"]] : [])].map(([l, v]) => (
                    <div className="oa-cell" key={l}><div className="oa-mono oa-dim">{l}</div><div className="v">{v}</div></div>
                  ))}
                  {station && (
                    <div className="oa-cell full">
                      <div className="oa-mono oa-dim">Next pass over {station.name}</div>
                      <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 8 }}>
                        {selPass === null ? <span className="oa-dim">Working out…</span>
                          : selPass === false ? <span className="oa-dim">None above {Number(station.min_elevation)}° in the next 48 h</span>
                          : selPass.continuous ? 'Above your horizon the whole time'
                          : selPass.inProgress ? <><b style={{ fontWeight: 500, color: C.live }}>Overhead now</b> · max {Math.round(selPass.maxEl)}°</>
                          : <>{whenUTC(selPass.aos)} UTC · <span className="oa-dim">{untilText(selPass.aos)}</span><br />
                              <span className="oa-mono oa-dim">Max {Math.round(selPass.maxEl)}° · {durText(selPass.duration)} · {compass(selPass.azAos)} → {compass(selPass.azLos)}</span></>}
                      </div>
                    </div>
                  )}
                  <div className="oa-cell full">
                    <div className="oa-mono oa-dim">Next 24 h</div>
                    {!user ? (
                      <div className="oa-note" style={{ marginTop: 8 }}>Sign in to see close approaches predicted for this satellite.</div>
                    ) : (() => {
                      const mine = risks.filter(r => r.id1 === sel.id || r.id2 === sel.id).sort((a, b) => a.distanceKm - b.distanceKm)
                      if (!mine.length) return (
                        <div className="oa-status" style={{ color: screened ? C.live : C.dim }}>
                          <i style={{ width: 6, height: 6, background: screened ? C.live : C.dim, display: 'block' }} />
                          {screened ? 'NO APPROACHES UNDER 5 KM' : 'NOT YET SCREENED'}
                        </div>
                      )
                      const c = mine[0], other = c.id1 === sel.id ? c.sat2 : c.sat1
                      return (
                        <>
                          <div className="oa-status" style={{ color: C.sig }}>
                            <i style={{ width: 6, height: 6, background: C.sig, display: 'block' }} />
                            {mine.length} APPROACH{mine.length > 1 ? 'ES' : ''} UNDER 5 KM
                          </div>
                          <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 10 }}>
                            Closest: <b style={{ fontWeight: 500 }}>{c.distanceKm} km</b> from {other}<br />
                            <span className="oa-mono oa-dim">{fmtTca(c.tca)}</span>
                          </div>
                        </>
                      )
                    })()}
                  </div>
                </div>
              ) : (
                <div className="oa-mono oa-dim" style={{ padding: '0 16px 16px' }}>Computing position…</div>
              )}
              <div className="oa-watch">
                {!user ? (
                  <>
                    <button className="oa-btn sec" onClick={() => setShowAuth(true)}>Sign in to get alerts</button>
                    <div className="oa-note">Get an email when anything is predicted to pass close to this satellite.</div>
                  </>
                ) : watchedIds.has(sel.id) ? (() => {
                  const w = watched.find(x => x.satellite_id === sel.id)
                  return (
                    <>
                      <div className="oa-watch-row">
                        <span className="oa-watch-on oa-mono"><i />Watching</span>
                        <div className="oa-th" role="group" aria-label="Alert distance">
                          {THRESHOLDS.map(km => (
                            <button key={km} className={Number(w?.threshold_km) === km ? 'on' : undefined} disabled={watchBusy}
                              onClick={() => doWatch(() => setThreshold(user.id, sel.id, km))}>{km} KM</button>
                          ))}
                        </div>
                      </div>
                      <button className="oa-btn sec" disabled={watchBusy} onClick={() => doWatch(() => unwatch(user.id, sel.id))}>Stop watching</button>
                      <div className="oa-note">Emails go to {user.email} when anything is predicted within {Number(w?.threshold_km) || 5} km.</div>
                    </>
                  )
                })() : watched.length >= WATCH_LIMIT ? (
                  <>
                    <button className="oa-btn sec" disabled>Watch this satellite</button>
                    <div className="oa-note">
                      You're watching {WATCH_LIMIT} satellites, the {isPro ? 'Pro' : 'free'} limit.{' '}
                      {isPro ? 'Stop watching one to add this.' : <>Stop watching one, or <a href="/pricing" style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>upgrade to Pro</a> to watch up to 25.</>}
                    </div>
                  </>
                ) : (
                  <>
                    <button className="oa-btn pri" disabled={watchBusy} onClick={() => doWatch(() => watch(user.id, sel, 5))}>Watch · email me close approaches</button>
                    <div className="oa-note">Emails you when anything is predicted within 5 km in the next 24 hours.</div>
                  </>
                )}
                {watchErr && <div className="oa-note" style={{ color: C.sig }}>{watchErr}</div>}
              </div>
            </section>
          )}
          {!leftOpen && !timeOpen && <a className="oa-credit oa-mono" href="https://celestrak.org" target="_blank" rel="noopener"
            style={{ bottom: 12 }}>Data: CelesTrak</a>}
        </main>
      </div>

      {planNote && (
        <div className="oa-mono" role="status" style={{ position: 'fixed', top: 64, left: '50%', transform: 'translateX(-50%)', zIndex: 60, background: C.bg2, border: `1px solid ${C.line2}`, padding: '10px 16px', color: C.fg }}>
          {planNote} <button className="oa-x" style={{ marginLeft: 10, fontSize: 14 }} onClick={() => setPlanNote(null)} aria-label="Dismiss">×</button>
        </div>
      )}
      {showAuth && <AuthModal user={user} onClose={() => setShowAuth(false)} />}
    </div>
  )
}

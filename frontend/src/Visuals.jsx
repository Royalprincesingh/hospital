import React from 'react';
export function BrandMark(){return <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="M16 7v18M7 16h18" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round"/><path d="M23 5h4v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg></span>}
const paths={
 dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 queue:'M4 6h16M4 12h16M4 18h10',
 notifications:'M5 17h14l-2-4V9a5 5 0 0 0-10 0v4z M10 20h4',
 appointments:'M4 5h16v16H4z M8 3v4M16 3v4M4 10h16',
 patients:'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a8 8 0 0 1 16 0v2',
 users:'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M17 11a2.5 2.5 0 1 0 0-5M3 20v-1.5a6 6 0 0 1 12 0V20M16 14.5a5 5 0 0 1 5 4.5V20',
 diseases:'M12 3v18M5 8h14M7 15h10M9 21h6',
 packages:'M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4M12 12v8',
 medicines:'M7 4h10v4H7z M6 8h12v13H6z M12 11v7M9 14.5h6',
 prescriptions:'M6 3h12v18H6z M9 8h6M9 12h6M9 16h4',
 bills:'M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8M8 12h8M8 16h4',
 suppliers:'M3 7h11v10H3z M14 10h4l3 3v4h-7z M7 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M17 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3',
 purchases:'M4 6h2l2.5 9h9.5l2-6H7.5 M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2M17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2',
 'stock-ledger':'M4 5h16v14H4z M4 10h16M10 10v9',
 'pharmacy-returns':'M9 14l-4-4 4-4 M5 10h10a4 4 0 0 1 0 8h-3',
 enrollments:'M4 5h16v14H4z M8 11l2.5 2.5L16 8',
 expenses:'M12 3v18M16.5 7.5a4 4 0 0 0-4-2.5h-1.5a3.5 3.5 0 0 0 0 7h2a3.5 3.5 0 0 1 0 7H11a4 4 0 0 1-4-2.5',
 reports:'M4 20h16M6 16V9M12 16V4M18 16v-5',
 'site-settings':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
 'billing-settings':'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8',
 'master-management':'M4 7h10M18 7h2M14 5v4M4 12h4M12 12h8M8 10v4M4 17h12M20 17h0M16 15v4',
 'admin-audit':'M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z M9.5 12l2 2 3.5-3.5'
};
export function ModuleIcon({name,size}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]||'M4 4h16v16H4z M8 9h8M8 14h8'}/></svg>}
export function ClinicalVisual(){return <div className="clinical-visual" aria-hidden="true"><svg viewBox="0 0 440 340" fill="none"><circle cx="220" cy="170" r="142" fill="#dedbfa"/><circle cx="220" cy="170" r="112" stroke="#bcb6ea" strokeDasharray="6 8"/><path d="M65 275H375" stroke="#a8a2d7" strokeWidth="2"/><rect x="120" y="76" width="200" height="200" rx="22" fill="#fff" stroke="#cbc5ee" strokeWidth="2"/><rect x="138" y="95" width="164" height="34" rx="9" fill="#f2f0ff"/><circle cx="155" cy="112" r="6" fill="#6558bb"/><path d="M170 112h88" stroke="#b3aee2" strokeWidth="5" strokeLinecap="round"/><rect x="138" y="143" width="164" height="76" rx="10" fill="#f3f8fa"/><path d="M151 183h29l12-22 16 42 18-51 13 31h48" stroke="#4f46a5" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/><rect x="138" y="233" width="70" height="13" rx="6" fill="#dedbfa"/><rect x="218" y="233" width="84" height="13" rx="6" fill="#dedbfa"/><rect x="42" y="120" width="91" height="78" rx="15" fill="#fff" stroke="#cbc5ee"/><path d="M87 138v42m-21-21h42" stroke="#4f46a5" strokeWidth="8" strokeLinecap="round"/><rect x="307" y="183" width="94" height="80" rx="15" fill="#fff" stroke="#cbc5ee"/><rect x="326" y="204" width="56" height="41" rx="5" fill="#f2f0ff" stroke="#4f46a5" strokeWidth="2"/><path d="M326 217h56M340 198v12M368 198v12m-28 19h7m7 0h7m7 0h4" stroke="#4f46a5" strokeWidth="2" strokeLinecap="round"/></svg><div className="visual-caption"><span>+</span> Connected patient care</div></div>}

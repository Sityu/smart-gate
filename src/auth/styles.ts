export const authStyles = `
  :root { color-scheme: dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #eef0f4; background: #15171c; -webkit-font-smoothing: antialiased; }
  * { box-sizing: border-box; }
  body { margin: 0; min-width: 280px; }
  [hidden] { display: none !important; }
  .shell { min-height: 100svh; display: flex; flex-direction: column; align-items: center; padding: 32px 20px 24px; }
  .brand { display: flex; align-items: center; gap: 10px; color: #eef0f4; font-size: 19px; font-weight: 600; letter-spacing: -.6px; text-decoration: none; }
  .brand svg { width: 30px; height: 30px; color: #89b0ff; }
  main { width: 100%; max-width: 420px; margin: auto 0; padding: 40px 0; }
  .card { padding: 36px 30px 26px; border: 1px solid #343943; border-radius: 28px; background: #1d2027; text-align: center; box-shadow: 0 16px 48px #00000018; }
  .gate-illustration { width: 96px; margin: 0 auto 28px; color: #a7c7ff; }
  .gate-illustration svg { display: block; width: 100%; height: auto; }
  h1 { margin: 0; font-size: 32px; font-weight: 550; letter-spacing: -1.2px; line-height: 1.2; }
  .intro { margin: 14px auto 28px; max-width: 29ch; color: #b7bfce; font-size: 16px; line-height: 1.6; }
  .name-field { text-align: left; margin-bottom: 20px; }
  .name-field label { display: block; margin-bottom: 8px; color: #e2e6ee; font-size: 14px; }
  .name-field label span { color: #929eaf; }
  .name-field input { width: 100%; padding: 14px; border: 1px solid #495363; border-radius: 12px; background: #15171c; color: #eef0f4; font: inherit; }
  .name-field input:focus-visible { outline: 2px solid #89b0ff; outline-offset: 3px; }
  button, a { -webkit-tap-highlight-color: transparent; }
  button { font: inherit; cursor: pointer; }
  .button { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-height: 56px; padding: 14px 18px; border: 1px solid transparent; border-radius: 14px; font-size: 16px; font-weight: 600; transition: background .15s, opacity .15s; }
  .primary { color: #14213a; background: #a7c7ff; }
  .primary:hover { background: #bfd6ff; }
  .secondary { margin-top: 12px; color: #b9c9e6; background: transparent; border-color: #3b414e; }
  .secondary:hover { background: #292e39; }
  .button svg { width: 20px; height: 20px; flex: none; }
  button:disabled { cursor: wait; opacity: .65; }
  a:focus-visible, button:focus-visible, summary:focus-visible { outline: 3px solid #89b0ff; outline-offset: 5px; }
  .spinner { display: none; width: 18px; height: 18px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; }
  [aria-busy="true"] .spinner { display: inline-block; animation: spin .8s linear infinite; }
  [aria-busy="true"] .button-icon { display: none; }
  .feedback { min-height: 44px; margin: 18px 0 24px; color: #aeb8c9; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
  .feedback[data-kind="error"] { color: #ffc0c4; }
  .feedback[data-kind="success"] { color: #91dfb6; }
  .privacy { display: flex; align-items: center; justify-content: center; gap: 7px; padding-top: 22px; border-top: 1px solid #343943; color: #929eaf; font-size: 12px; }
  .privacy svg { width: 14px; height: 14px; }
  details { margin: 24px auto 0; max-width: 340px; text-align: center; color: #929eaf; font-size: 13px; line-height: 1.7; }
  summary { display: inline-block; cursor: pointer; color: #b9c3d3; }
  summary::after { content: ' +'; padding-left: 4px; color: #89b0ff; }
  details[open] summary::after { content: ' −'; }
  details p { margin: 12px 0 0; }
  .text-button { padding: 10px 4px; border: 0; background: transparent; color: #aeb8c9; font-size: 13px; text-decoration: none; }
  .text-button:hover { color: #eef0f4; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (max-width: 360px) { .shell { padding: 24px 16px 16px; } .card { padding: 28px 20px 22px; } h1 { font-size: 28px; } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`;

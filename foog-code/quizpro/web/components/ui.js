'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import clsx from 'clsx';
import { CheckCircle2, Loader2, X, XCircle } from 'lucide-react';

export function Button({ variant = 'primary', size = 'md', loading, className, children, ...props }) {
  const variants = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm',
    yellow: 'bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-sm',
    outline: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
    ghost: 'text-slate-600 hover:bg-slate-100',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    white: 'bg-white text-brand-700 hover:bg-brand-50 shadow-sm',
    glass: 'border-2 border-white/80 text-white hover:bg-white/10',
  };
  const sizes = { sm: 'h-8 px-3 text-sm', md: 'h-10 px-4 text-sm', lg: 'h-12 px-6 text-base', xl: 'h-14 px-8 text-lg' };
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.97] disabled:pointer-events-none disabled:opacity-50',
        variants[variant], sizes[size], className,
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export const Card = ({ className, children, ...p }) => (
  <div className={clsx('rounded-2xl border border-slate-100 bg-white shadow-card', className)} {...p}>{children}</div>
);

export function Field({ label, hint, error, children }) {
  return (
    <label className="block">
      {label && <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const inputCls = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-100';
export const Input = ({ className, ...p }) => <input className={clsx(inputCls, className)} {...p} />;
export const Textarea = ({ className, ...p }) => <textarea className={clsx(inputCls, 'resize-y', className)} {...p} />;
export const Select = ({ className, options, ...p }) => (
  <select className={clsx(inputCls, 'pr-8', className)} {...p}>
    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
);

export const Spinner = ({ className }) => <Loader2 className={clsx('h-6 w-6 animate-spin text-brand-600', className)} />;

export const PageLoader = () => (
  <div className="flex min-h-[50vh] items-center justify-center"><Spinner className="h-8 w-8" /></div>
);

export function Badge({ color = 'slate', children }) {
  const colors = {
    green: 'bg-green-100 text-green-700', blue: 'bg-brand-100 text-brand-700', amber: 'bg-amber-100 text-amber-700',
    red: 'bg-red-100 text-red-700', slate: 'bg-slate-100 text-slate-600', purple: 'bg-violet-100 text-violet-700',
  };
  return <span className={clsx('inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-semibold', colors[color])}>{children}</span>;
}

export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    if (!open) return;
    const h = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div className={clsx('w-full animate-pop rounded-2xl bg-white p-6 shadow-2xl', wide ? 'max-w-2xl' : 'max-w-md')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="Yopish"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {Icon && <div className="mb-4 rounded-2xl bg-brand-50 p-4 text-brand-600"><Icon className="h-8 w-8" /></div>}
      <h3 className="text-lg font-bold text-slate-800">{title}</h3>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

// ───────── toasts ─────────
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, type = 'success') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={clsx('pointer-events-auto flex max-w-sm animate-rise items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg', t.type === 'error' ? 'bg-red-600' : 'bg-slate-900')}>
            {t.type === 'error' ? <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

import type { InputHTMLAttributes } from 'react';
import { haptic } from '../../services/haptics';

/**
 * Interruttore: resta un vero checkbox (tastiera, lettori di schermo, moduli), disegnato come una levetta.
 * Il pomello si allunga sotto il dito e arriva con una molla; acceso e spento hanno due vibrazioni diverse.
 */
export function Switch({ className = '', onChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className={`switch ${className}`}>
      <input
        type="checkbox"
        onChange={(e) => { haptic(e.target.checked ? 'on' : 'off'); onChange?.(e); }}
        {...rest}
      />
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
    </span>
  );
}

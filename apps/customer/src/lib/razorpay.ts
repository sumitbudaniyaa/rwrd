import { clientEnv } from '../config/env.js';
import type { RazorpayConstructor } from '../vite-env.d.ts';

let scriptLoadPromise: Promise<RazorpayConstructor> | null = null;

/**
 * Loads the external Razorpay Checkout SDK cleanly on demand (or reuses an existing global instance),
 * returning a typed constructor without hardcoding script URLs.
 */
export function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout is only available in browser sessions.'));
  }

  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<RazorpayConstructor>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${clientEnv.VITE_RAZORPAY_CHECKOUT_SCRIPT_URL}"]`,
    );
    if (existingScript) {
      existingScript.addEventListener('load', () => {
        if (window.Razorpay) {
          resolve(window.Razorpay);
        } else {
          scriptLoadPromise = null;
          reject(new Error('Razorpay SDK loaded without initializing window.Razorpay'));
        }
      });
      existingScript.addEventListener('error', () => {
        scriptLoadPromise = null;
        reject(new Error('Unable to load online payment checkout script'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = clientEnv.VITE_RAZORPAY_CHECKOUT_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) {
        resolve(window.Razorpay);
      } else {
        scriptLoadPromise = null;
        reject(new Error('Online checkout SDK failed to initialize'));
      }
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Unable to reach online payment gateway. Please retry or pay at counter.'));
    };
    document.body.appendChild(script);
  });

  return scriptLoadPromise;
}

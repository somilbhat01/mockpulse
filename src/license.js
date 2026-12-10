'use strict';

/**
 * Lightweight license verification for MockPulse Pro.
 *
 * Free tier includes:
 * - Unlimited local webhook & HTTP request inspection
 * - Up to 10 active mock routes
 * - Chaos latency & fault injection
 * - cURL export
 *
 * Pro tier unlocks:
 * - Unlimited mock routes
 * - Go (net/http) & Node.js handler stub generation
 *
 * Configure LEMON_SQUEEZY_STORE_ID before publishing to enforce live keys
 * via Lemon Squeezy's free License API (zero backend required).
 */

const FREE_ROUTE_LIMIT = 10;
const LEMON_SQUEEZY_ACTIVATE_URL = 'https://api.lemonsqueezy.com/v1/licenses/activate';
const LEMON_SQUEEZY_STORE_ID = ''; // Set your numeric Lemon Squeezy store ID before publishing

/**
 * @param {string} key
 * @param {string} [instanceName='vscode-mockpulse']
 * @returns {Promise<{ valid: boolean, tier: 'pro' | 'free', message: string }>}
 */
async function verifyLicenseKey(key, instanceName = 'vscode-mockpulse') {
  const trimmed = String(key || '').trim();
  if (!trimmed) {
    return { valid: false, tier: 'free', message: 'License key cannot be empty.' };
  }

  // Local preview key for testing Pro UI prior to connecting Lemon Squeezy
  if (!LEMON_SQUEEZY_STORE_ID && trimmed.startsWith('MP-PRO-')) {
    return {
      valid: true,
      tier: 'pro',
      message: 'Pro preview activated (connect LEMON_SQUEEZY_STORE_ID before release).'
    };
  }

  if (!LEMON_SQUEEZY_STORE_ID) {
    return {
      valid: false,
      tier: 'free',
      message: 'License store ID not configured yet. Use MP-PRO-PREVIEW to test Pro locally.'
    };
  }

  try {
    const res = await fetch(LEMON_SQUEEZY_ACTIVATE_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        license_key: trimmed,
        instance_name: instanceName
      })
    });

    const data = await res.json();
    const storeId = String(data?.meta?.store_id ?? '');
    if (data?.activated && storeId === String(LEMON_SQUEEZY_STORE_ID)) {
      return { valid: true, tier: 'pro', message: 'MockPulse Pro activated!' };
    }

    return {
      valid: false,
      tier: 'free',
      message: data?.error || 'Invalid or already maxed-out license key.'
    };
  } catch (err) {
    return {
      valid: false,
      tier: 'free',
      message: `Could not reach licensing server: ${err.message}`
    };
  }
}

module.exports = {
  FREE_ROUTE_LIMIT,
  verifyLicenseKey
};

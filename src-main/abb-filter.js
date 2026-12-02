const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Compile a single device-name filter rule token.
 * Supports:
 * - RegExp literal: `/^ROBOT_\d{4}$/i` or `regex:^ROBOT_\d{4}$`
 * - Mask with digit placeholders: `ROBOT_XXXX` (2+ consecutive `X` => digits `\d`), `BOT-###` (`#` => `\d`), `*` => `.*`, `?` => `.`
 * - Plain substring: `MyRobot` (case-insensitive substring match when no mask/regex tokens are present)
 *
 * @param {string} rawToken
 * @returns {{raw: string, type: 'regex'|'mask'|'substring', regex: RegExp|null, substring: string, error: string|null, description: string}}
 */
const compileSingleToken = (rawToken) => {
  const token = String(rawToken || '').trim();
  if (!token) {
    return {
      raw: '',
      type: 'substring',
      regex: null,
      substring: '',
      error: null,
      description: 'any'
    };
  }

  // Regex literal: /pattern/flags
  if (token.startsWith('/') && token.length >= 2) {
    const lastSlash = token.lastIndexOf('/');
    if (lastSlash > 0) {
      const pattern = token.slice(1, lastSlash);
      const flags = token.slice(lastSlash + 1) || 'i';
      try {
        const regex = new RegExp(pattern, flags);
        return {
          raw: token,
          type: 'regex',
          regex,
          substring: '',
          error: null,
          description: `RegExp /${pattern}/${flags}`
        };
      } catch (err) {
        return {
          raw: token,
          type: 'regex',
          regex: null,
          substring: '',
          error: err.message || 'Invalid RegExp',
          description: 'invalid-regex'
        };
      }
    }
  }

  // Explicit regex: prefix
  if (token.toLowerCase().startsWith('regex:')) {
    const pattern = token.slice(6).trim();
    try {
      const regex = new RegExp(pattern, 'i');
      return {
        raw: token,
        type: 'regex',
        regex,
        substring: '',
        error: null,
        description: `RegExp /${pattern}/i`
      };
    } catch (err) {
      return {
        raw: token,
        type: 'regex',
        regex: null,
        substring: '',
        error: err.message || 'Invalid RegExp',
        description: 'invalid-regex'
      };
    }
  }

  // Mask mode if *, ?, #, or 2+ consecutive uppercase X (like ROBOT_XXXX) are present
  const hasMaskTokens = /[*?#]|X{2,}/.test(token);
  if (hasMaskTokens) {
    let regexStr = '^';
    let i = 0;
    while (i < token.length) {
      const ch = token[i];
      if (ch === '*') {
        regexStr += '.*';
        i++;
      } else if (ch === '?') {
        regexStr += '.';
        i++;
      } else if (ch === '#') {
        regexStr += '\\d';
        i++;
      } else if (ch === 'X') {
        let run = 1;
        while (i + run < token.length && token[i + run] === 'X') {
          run++;
        }
        if (run >= 2) {
          regexStr += `\\d{${run}}`;
          i += run;
        } else {
          regexStr += 'X';
          i++;
        }
      } else {
        regexStr += escapeRegex(ch);
        i++;
      }
    }
    regexStr += '$';
    return {
      raw: token,
      type: 'mask',
      regex: new RegExp(regexStr, 'i'),
      substring: '',
      error: null,
      description: `Mask (${regexStr})`
    };
  }

  // Plain case-insensitive substring
  return {
    raw: token,
    type: 'substring',
    regex: null,
    substring: token.toLowerCase(),
    error: null,
    description: `Contains "${token}"`
  };
};

/**
 * Split a rule string or array of rule strings into compiled matchers.
 * Multiple rules can be separated by `,` or `;` unless inside a `/regex/` literal.
 *
 * @param {string|string[]} ruleInput
 * @returns {{active: boolean, raw: string, tokens: Array, errors: string[]}}
 */
const parseDeviceFilterRule = (ruleInput) => {
  if (Array.isArray(ruleInput)) {
    const joined = ruleInput.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    return parseDeviceFilterRule(joined);
  }
  const raw = String(ruleInput || '').trim();
  if (!raw) {
    return {
      active: false,
      valid: true,
      kind: 'none',
      error: null,
      raw: '',
      tokens: [],
      errors: []
    };
  }

  // If the whole rule is a single /regex/flags or regex:... do not split on commas inside regex
  let rawTokens;
  if ((raw.startsWith('/') && raw.lastIndexOf('/') > 0) || raw.toLowerCase().startsWith('regex:')) {
    rawTokens = [raw];
  } else {
    rawTokens = raw.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  }

  const tokens = rawTokens.map(compileSingleToken);
  const errors = tokens.filter((t) => t.error).map((t) => t.error);
  const kind = tokens.length === 0
    ? 'none'
    : (tokens.length > 1 ? 'list' : tokens[0].type);
  return {
    active: tokens.length > 0,
    valid: errors.length === 0,
    kind,
    error: errors.length > 0 ? errors[0] : null,
    raw,
    tokens,
    errors
  };
};

/**
 * Check whether a discovered device matches the compiled (or raw) rule.
 *
 * @param {object} device - `{name, address, peripheralId, serviceUuids}`
 * @param {string|object} ruleOrParsed
 * @returns {{valid: boolean, matched: boolean, reason: string, matchedToken: string|null}}
 */
const matchesDeviceFilterRule = (device, ruleOrParsed) => {
  const parsed = (ruleOrParsed && typeof ruleOrParsed === 'object' && Array.isArray(ruleOrParsed.tokens))
    ? ruleOrParsed
    : parseDeviceFilterRule(ruleOrParsed);

  if (!parsed.active) {
    return {
      valid: true,
      matched: true,
      reason: 'No active filter rule',
      matchedToken: null
    };
  }

  if (parsed.errors.length > 0 && parsed.tokens.every((t) => t.error)) {
    return {
      valid: false,
      matched: false,
      reason: `Invalid filter rule: ${parsed.errors[0]}`,
      matchedToken: null
    };
  }

  const name = String((device && device.name) || '').trim();
  const address = String((device && device.address) || '').trim();
  const uuids = Array.isArray(device && device.serviceUuids)
    ? device.serviceUuids.map((u) => String(u).toLowerCase())
    : [];

  for (const token of parsed.tokens) {
    if (token.error) continue;
    if (token.type === 'regex' || token.type === 'mask') {
      if (token.regex && (token.regex.test(name) || (address && token.regex.test(address)))) {
        return {
          valid: true,
          matched: true,
          reason: `Matched ${token.description}`,
          matchedToken: token.raw
        };
      }
    } else if (token.type === 'substring') {
      if (name.toLowerCase().includes(token.substring) ||
          (address && address.toLowerCase().includes(token.substring)) ||
          uuids.some((u) => u.includes(token.substring))) {
        return {
          valid: true,
          matched: true,
          reason: `Matched ${token.description}`,
          matchedToken: token.raw
        };
      }
    }
  }

  return {
    valid: parsed.errors.length === 0,
    matched: false,
    reason: `Name "${name || '(unnamed)'}" does not match "${parsed.raw}"`,
    matchedToken: null
  };
};

module.exports = {
  parseDeviceFilterRule,
  matchesDeviceFilterRule
};

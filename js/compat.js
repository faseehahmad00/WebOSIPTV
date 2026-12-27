/**
 * Feature-detected polyfills for webOS 4+ (Chromium 53+).
 * Plain ES5 — must not be rewritten by Vite.
 */
(function () {
  'use strict';

  if (typeof Object.values !== 'function') {
    Object.values = function (obj) {
      var keys = Object.keys(obj);
      var out = [];
      for (var i = 0; i < keys.length; i++) out.push(obj[keys[i]]);
      return out;
    };
  }

  if (typeof Object.entries !== 'function') {
    Object.entries = function (obj) {
      var keys = Object.keys(obj);
      var out = [];
      for (var i = 0; i < keys.length; i++) out.push([keys[i], obj[keys[i]]]);
      return out;
    };
  }

  if (typeof Object.fromEntries !== 'function') {
    Object.fromEntries = function (entries) {
      var out = {};
      if (!entries) return out;
      var list = Array.isArray(entries) ? entries : Array.from(entries);
      for (var i = 0; i < list.length; i++) {
        var pair = list[i];
        if (pair && pair.length >= 2) out[pair[0]] = pair[1];
      }
      return out;
    };
  }

  if (typeof String.prototype.padStart !== 'function') {
    String.prototype.padStart = function (targetLength, padString) {
      var str = String(this);
      var target = targetLength >> 0;
      var pad = padString === undefined ? ' ' : String(padString);
      if (str.length >= target) return str;
      target = target - str.length;
      if (target > pad.length) {
        pad += pad.repeat ? pad.repeat(Math.ceil(target / pad.length)) : Array(Math.ceil(target / pad.length) + 1).join(pad);
      }
      return pad.slice(0, target) + str;
    };
  }

  if (typeof String.prototype.padEnd !== 'function') {
    String.prototype.padEnd = function (targetLength, padString) {
      var str = String(this);
      var target = targetLength >> 0;
      var pad = padString === undefined ? ' ' : String(padString);
      if (str.length >= target) return str;
      target = target - str.length;
      if (target > pad.length) {
        pad += pad.repeat ? pad.repeat(Math.ceil(target / pad.length)) : Array(Math.ceil(target / pad.length) + 1).join(pad);
      }
      return str + pad.slice(0, target);
    };
  }

  if (typeof Promise !== 'undefined' && typeof Promise.prototype.finally !== 'function') {
    Promise.prototype.finally = function (onFinally) {
      var P = this.constructor || Promise;
      return this.then(
        function (value) {
          return P.resolve(typeof onFinally === 'function' ? onFinally() : onFinally).then(function () {
            return value;
          });
        },
        function (reason) {
          return P.resolve(typeof onFinally === 'function' ? onFinally() : onFinally).then(function () {
            throw reason;
          });
        }
      );
    };
  }

  if (typeof globalThis === 'undefined') {
    try {
      Object.defineProperty(Object.prototype, '__globalThis__', {
        get: function () {
          return this;
        },
        configurable: true,
      });
      // eslint-disable-next-line no-undef
      __globalThis__.globalThis = __globalThis__;
      delete Object.prototype.__globalThis__;
    } catch (e) {
      if (typeof window !== 'undefined') window.globalThis = window;
      else if (typeof self !== 'undefined') self.globalThis = self;
    }
  }

  if (typeof queueMicrotask !== 'function') {
    window.queueMicrotask = function (cb) {
      Promise.resolve()
        .then(cb)
        .catch(function (err) {
          setTimeout(function () {
            throw err;
          }, 0);
        });
    };
  }

  if (typeof Array.prototype.flat !== 'function') {
    Array.prototype.flat = function flat(depth) {
      var d = depth === undefined ? 1 : Number(depth) || 0;
      var result = [];
      for (var i = 0; i < this.length; i++) {
        var item = this[i];
        if (Array.isArray(item) && d > 0) {
          result = result.concat(item.flat(d - 1));
        } else {
          result.push(item);
        }
      }
      return result;
    };
  }

  if (typeof Array.prototype.flatMap !== 'function') {
    Array.prototype.flatMap = function (fn, thisArg) {
      return Array.prototype.map.call(this, fn, thisArg).flat(1);
    };
  }
})();

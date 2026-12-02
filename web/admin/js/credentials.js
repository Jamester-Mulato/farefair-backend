/* Administrator role metadata and the signed-in account list.
 *
 * Credentials are never embedded in this file. The API verifies scrypt hashes
 * in PostgreSQL and returns the account list only after a real session exists;
 * the browser stores just the opaque session token.
 */
(function (global) {
  'use strict';

  const ROLES = {
    super_admin: {
      label: 'Administrator',
      short: 'Admin',
      description: 'Full access to every city dataset, fare matrix, audit trail and console setting.',
    },
    city_admin: {
      label: 'City administrator',
      short: 'City admin',
      description: 'Edits fare matrices and dataset details for assigned cities only.',
    },
    analyst: {
      label: 'Data analyst',
      short: 'Analyst',
      description: 'Read-only access to datasets and trip records, with CSV exports.',
    },
  };

  // Accounts returned by GET /v1/auth/accounts after a server sign-in.
  let serverAccounts = null;

  function initials(name) {
    return String(name || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  }

  function can(user, action, cityId) {
    if (!user) return false;
    switch (action) {
      case 'city.edit':
      case 'fare.edit':
        return user.role === 'super_admin'
          || (user.role === 'city_admin' && user.scope.indexOf(cityId) !== -1);
      case 'city.activate':
      case 'settings.view':
      case 'settings.reset':
      case 'accounts.view':
        return user.role === 'super_admin';
      case 'audit.view':
        return user.role === 'super_admin' || user.role === 'city_admin';
      case 'export':
      case 'city.view':
      case 'fare.view':
      case 'ordinance.view':
      case 'trip.view':
        return true;
      default:
        return false;
    }
  }

  function inScope(user, cityId) {
    if (!user) return false;
    return user.role === 'super_admin' || user.scope.indexOf(cityId) !== -1;
  }

  function accounts() {
    return serverAccounts ? serverAccounts.slice() : [];
  }

  function setAccounts(list) {
    if (!Array.isArray(list) || !list.length) {
      serverAccounts = null;
      return;
    }
    serverAccounts = list.map((account) => ({
      id: account.id,
      name: account.name || account.displayName || account.email,
      username: account.username || String(account.email || '').split('@')[0],
      email: account.email,
      role: account.role,
      title: account.title || 'Administrator',
      scope: Array.isArray(account.scope) ? account.scope.slice() : [],
      initials: initials(account.name || account.email),
    }));
  }

  global.FareFairAuth = {
    ROLES,
    accounts,
    setAccounts,
    can,
    inScope,
    initials,
    roleInfo(role) {
      return ROLES[role] || { label: role, short: role, description: '' };
    },
  };
})(window);

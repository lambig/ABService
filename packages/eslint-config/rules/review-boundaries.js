const property = node => node?.type === 'Identifier' ? node.name : node?.value;
const member = node => node?.type === 'MemberExpression' && property(node.property);
const literal = node => node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined;

export const externalCommand = {
  meta: { type: 'problem', schema: [{ type: 'array', items: { type: 'string' } }], messages: {
    boundary: 'Use sourceInput for Git/source selection. Worktree copy APIs are forbidden. External commands here must be named imports, called directly with an allowed literal executable: {{commands}}.',
  } },
  create(context) {
    const allowed = context.options[0] ?? [];
    const report = node => context.report({ node, messageId: 'boundary', data: { commands: allowed.join(', ') || '(none)' } });
    return {
      ImportDeclaration(node) {
        if (/^(?:node:)?fs(?:\/promises)?$/.test(node.source.value)) {
          for (const specifier of node.specifiers) {
            if (specifier.type !== 'ImportSpecifier' || ['cp', 'cpSync', 'copyFile', 'copyFileSync', 'promises', 'default'].includes(property(specifier.imported))) report(specifier);
          }
          return;
        }
        if (['node:module', 'module'].includes(node.source.value)) {
          for (const specifier of node.specifiers)
            if (specifier.type !== 'ImportSpecifier' || ['createRequire', 'default', 'Module'].includes(property(specifier.imported))) report(specifier);
          return;
        }
        if (!['node:child_process', 'child_process'].includes(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier' || !['execFileSync', 'spawn'].includes(property(specifier.imported))) {
            report(specifier); continue;
          }
          const variable = context.sourceCode.getDeclaredVariables(node).find(value => value.name === specifier.local.name);
          for (const reference of variable?.references ?? []) {
            const call = reference.identifier.parent;
            if (call.type !== 'CallExpression' || call.callee !== reference.identifier || !allowed.includes(literal(call.arguments[0]))) report(reference.identifier);
          }
        }
      },
      ImportExpression: report,
      'CallExpression[callee.name="require"]'(node) {
        let scope = context.sourceCode.getScope(node);
        while (scope && !scope.set.has('require')) scope = scope.upper;
        // A local assertion named require is not CommonJS module loading.
        if (!scope?.set.get('require')?.defs.some(def =>
          ['ArrowFunctionExpression', 'FunctionExpression'].includes(def.node.init?.type))) report(node);
      },
    };
  },
};

export const urlIdentity = {
  meta: { type: 'problem', schema: [], messages: {
    boundary: 'Compare URLs through samePageUrl, sameRequestUrl or matchesDocumentUrl; only Document matching omits a fragment.',
  } },
  create(context) {
    const stringTransforms = new Set(['split', 'replace', 'replaceAll', 'slice', 'substring', 'substr',
      'trim', 'trimStart', 'trimEnd', 'toLowerCase', 'toUpperCase', 'toString', 'normalize', 'concat']);
    const comparisons = new Set(['samePageUrl', 'sameRequestUrl', 'matchesDocumentUrl']);
    const urlBinding = (pattern, name, derived = false) => {
      if (!pattern) return false;
      if (pattern.type === 'Identifier') return derived && pattern.name === name;
      if (pattern.type === 'AssignmentPattern') return urlBinding(pattern.left, name, derived);
      if (pattern.type === 'ObjectPattern') return pattern.properties.some(p => p.type === 'Property'
        && urlBinding(p.value, name, derived || ['url', 'href'].includes(property(p.key))));
      if (pattern.type === 'ArrayPattern') return pattern.elements.some(p => urlBinding(p, name, derived));
      return false;
    };
    const isUrl = (node, seen = new Set()) => {
      if (!node || seen.has(node)) return false;
      seen.add(node);
      if (node.type === 'ChainExpression') return isUrl(node.expression, seen);
      if (node.type === 'MemberExpression') {
        if (node.object.type === 'MetaProperty') return false;
        if (['url', 'href'].includes(member(node))) return true;
        // Numeric indexing preserves split URL parts; origin/path comparisons do not compare page identity.
        return node.computed && isUrl(node.object, seen);
      }
      if (node.type === 'CallExpression') {
        if (node.callee.type === 'Identifier' && comparisons.has(node.callee.name)) return false;
        if (node.callee.type === 'MemberExpression') {
          if (member(node.callee) === 'url') return true;
          return stringTransforms.has(member(node.callee)) && isUrl(node.callee.object, seen);
        }
        return isUrl(node.callee, seen);
      }
      if (node.type !== 'Identifier') return false;
      if (/Url$/.test(node.name)) return true;
      let scope = context.sourceCode.getScope(node);
      while (scope) {
        const value = scope.set.get(node.name);
        if (value) return value.defs.some(def =>
          (def.type === 'Parameter' && def.node.params.some(param => urlBinding(param, node.name)))
          || urlBinding(def.node.id, node.name) || (def.node.id?.type !== 'ObjectPattern' && isUrl(def.node.init, seen)));
        scope = scope.upper;
      }
      return false;
    };
    return { BinaryExpression(node) {
      if ([node.left, node.right].some(value => member(value) === 'url' && value.object.type === 'MetaProperty')) return;
      if (['===', '!==', '==', '!='].includes(node.operator) && (isUrl(node.left) || isUrl(node.right)))
        context.report({ node, messageId: 'boundary' });
    } };
  },
};

export const siteContentsBoundary = {
  meta: { type: 'problem', schema: [], messages: {
    boundary: 'Read shared site contents through the request-scoped site API; do not import listSiteContents or the API client namespace in a renderer.',
  } },
  create(context) {
    const client = source => /(?:^|\/)api\/client(?:\.[cm]?[jt]s)?$/.test(source);
    return {
      ImportExpression(node) {
        if (typeof node.source.value !== 'string' || client(node.source.value)) context.report({ node, messageId: 'boundary' });
      },
      ExportNamedDeclaration(node) {
        if (node.source && client(node.source.value) && node.exportKind !== 'type')
          for (const specifier of node.specifiers)
            if (specifier.exportKind !== 'type' && property(specifier.local) === 'listSiteContents') context.report({ node: specifier, messageId: 'boundary' });
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== 'type' && client(node.source.value)) context.report({ node, messageId: 'boundary' });
      },
      ImportDeclaration(node) {
      if (!/(?:^|\/)api\/client(?:\.[cm]?[jt]s)?$/.test(node.source.value)) return;
      for (const specifier of node.specifiers) {
        if (node.importKind === 'type' || specifier.importKind === 'type') continue;
        if (specifier.type !== 'ImportSpecifier' || property(specifier.imported) === 'listSiteContents')
          context.report({ node: specifier, messageId: 'boundary' });
      }
    } };
  },
};

export const workspaceOwnership = {
  meta: { type: 'problem', schema: [], messages: {
    ownership: 'Current workspace fixtures require abservice.ciTracks. Mark a local legacy/invalid fixture with a workspace-fixture comment explaining its purpose.',
  } },
  create(context) {
    return { ObjectExpression(node) {
      const fields = new Map(node.properties.filter(p => p.type === 'Property').map(p => [property(p.key), p.value]));
      const ownership = fields.get('abservice');
      const tracks = ownership?.type === 'ObjectExpression'
        ? ownership.properties.findLast(p => p.type === 'Property' && property(p.key) === 'ciTracks')?.value : undefined;
      const absent = !ownership || ownership.name === 'undefined' || ownership.type === 'Literal'
        || (ownership.type === 'ObjectExpression' && (!tracks || tracks.name === 'undefined'));
      const workspace = fields.has('name') && fields.has('location');
      if (!(workspace && absent) && !(fields.has('abservice') && absent)) return;
      const explicit = context.sourceCode.getCommentsBefore(node).some(comment =>
        /workspace-fixture: (?:legacy|invalid) - \S.+/.test(comment.value));
      if (!explicit) context.report({ node, messageId: 'ownership' });
    } };
  },
};

export const reviewPlugin = { rules: {
  'external-command': externalCommand,
  'url-identity': urlIdentity,
  'site-contents': siteContentsBoundary,
  'workspace-ownership': workspaceOwnership,
} };

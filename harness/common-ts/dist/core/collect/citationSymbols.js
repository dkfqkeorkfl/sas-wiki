import { isCitationIdentifier } from '../pure/citations.js';
import { compareText } from '../pure/validation.js';
import { parseSourceSyntax } from './sourceSyntax.js';
export function collectCitationSymbols(file, source) {
    const parsed = parseSourceSyntax({ file, source });
    if (!parsed.ok)
        return parsed;
    const { compiler, sourceFile } = parsed.value;
    const names = new Set();
    const members = new Map();
    const opaqueOwners = new Set();
    function bindingNames(name) {
        return compiler.isIdentifier(name)
            ? [name.text]
            : name.elements.flatMap((element) => compiler.isOmittedExpression(element) ? [] : bindingNames(element.name));
    }
    function memberName(name) {
        return name &&
            (compiler.isIdentifier(name) || compiler.isStringLiteral(name)) &&
            isCitationIdentifier(name.text)
            ? name.text
            : undefined;
    }
    function addParameterProperties(owner, constructor, known) {
        for (const parameter of constructor.parameters) {
            if (!compiler.isParameterPropertyDeclaration(parameter, constructor))
                continue;
            if (compiler.isIdentifier(parameter.name))
                known.add(parameter.name.text);
            else
                opaqueOwners.add(owner);
        }
    }
    function addMembers(owner, elements) {
        const known = members.get(owner) ?? new Set();
        members.set(owner, known);
        for (const element of elements) {
            if (compiler.isConstructorDeclaration(element)) {
                addParameterProperties(owner, element, known);
                continue;
            }
            const name = 'name' in element ? memberName(element.name) : undefined;
            if (name === undefined)
                opaqueOwners.add(owner);
            else
                known.add(name);
        }
    }
    function statementNames(statement) {
        if (compiler.isVariableStatement(statement))
            return statement.declarationList.declarations.flatMap((declaration) => bindingNames(declaration.name));
        if (compiler.isExportDeclaration(statement) &&
            statement.exportClause &&
            compiler.isNamedExports(statement.exportClause))
            return statement.exportClause.elements.map((element) => element.name.text);
        if ((compiler.isFunctionDeclaration(statement) ||
            compiler.isClassDeclaration(statement) ||
            compiler.isInterfaceDeclaration(statement) ||
            compiler.isTypeAliasDeclaration(statement) ||
            compiler.isEnumDeclaration(statement) ||
            compiler.isModuleDeclaration(statement)) &&
            statement.name &&
            compiler.isIdentifier(statement.name))
            return [statement.name.text];
        return [];
    }
    function collectNamespaceMembers(statement) {
        if (!compiler.isIdentifier(statement.name) ||
            !statement.body ||
            !compiler.isModuleBlock(statement.body))
            return;
        const known = members.get(statement.name.text) ?? new Set();
        for (const child of statement.body.statements)
            for (const name of statementNames(child))
                known.add(name);
        members.set(statement.name.text, known);
    }
    function collectVariableMembers(statement) {
        for (const declaration of statement.declarationList.declarations) {
            if (compiler.isIdentifier(declaration.name) &&
                declaration.initializer &&
                compiler.isObjectLiteralExpression(declaration.initializer))
                addMembers(declaration.name.text, declaration.initializer.properties);
        }
    }
    function collectStatement(statement) {
        for (const name of statementNames(statement))
            names.add(name);
        if (compiler.isClassDeclaration(statement) ||
            compiler.isInterfaceDeclaration(statement) ||
            compiler.isEnumDeclaration(statement)) {
            if (statement.name)
                addMembers(statement.name.text, statement.members);
        }
        else if (compiler.isModuleDeclaration(statement))
            collectNamespaceMembers(statement);
        else if (compiler.isVariableStatement(statement))
            collectVariableMembers(statement);
    }
    for (const statement of sourceFile.statements)
        collectStatement(statement);
    return {
        ok: true,
        value: {
            file,
            names: [...names].toSorted(compareText),
            members: Object.fromEntries([...members].map(([name, values]) => [name, [...values].toSorted(compareText)])),
            opaqueOwners: [...opaqueOwners].toSorted(compareText),
        },
    };
}

import Ajv from 'ajv';
import * as ohm from 'ohm-js';

export type AstNode = {
  type: string;
  name?: string;
  value?: string;
  children?: AstNode[];
};

export type GrammarAstResult = {
  ast: AstNode[];
  errors?: { message: string }[];
};

export type ParseResult = {
  success: boolean;
  ast?: AstNode;
  errors?: { message: string; location?: { index: number } }[];
};

export class GrammarParser {
  private static ajv = new Ajv();

  static generateGrammarAst(
    grammarType: 'JSON Schema' | 'GBNF Grammar',
    text: string
  ): GrammarAstResult {
    if (grammarType === 'JSON Schema') {
      try {
        const schemaObj = JSON.parse(text);
        const ast: AstNode = this.jsonToAst(schemaObj, 'root');
        return { ast: [ast] };
      } catch (e: any) {
        return { ast: [], errors: [{ message: e.message }] };
      }
    } else {
      // GBNF Grammar
      try {
        const grammar = ohm.grammar(text);
        const ast: AstNode[] = Object.entries(grammar.rules).map(
          ([ruleName, ruleObj]) => ({
            type: 'Rule',
            name: ruleName,
            value: ruleObj.toString(),
          })
        );
        return { ast };
      } catch (e: any) {
        return { ast: [], errors: [{ message: e.message }] };
      }
    }
  }

  static parseTestInput(
    grammarType: 'JSON Schema' | 'GBNF Grammar',
    grammarText: string,
    input: string
  ): ParseResult {
    if (grammarType === 'JSON Schema') {
      try {
        const schemaObj = JSON.parse(grammarText);
        const validate = this.ajv.compile(schemaObj);
        const data = JSON.parse(input);
        const valid = validate(data);
        if (valid) {
          const ast = this.jsonToAst(data, 'root');
          return { success: true, ast };
        } else {
          const errors = (validate.errors || []).map(err => ({
            message: `Error at ${err.instancePath || '/'}: ${err.message}`,
          }));
          return { success: false, errors };
        }
      } catch (e: any) {
        return { success: false, errors: [{ message: e.message }] };
      }
    } else {
      try {
        const grammar = ohm.grammar(grammarText);
        const matchResult = grammar.match(input);
        if (matchResult.succeeded()) {
          const cst = matchResult.cst();
          const ast = this.cstNodeToAst(cst);
          return { success: true, ast };
        } else {
          const furthest = matchResult.getRightmostFailurePosition();
          const expected = matchResult.getExpectedText();
          return {
            success: false,
            errors: [
              { message: `Expected ${expected}`, location: { index: furthest } },
            ],
          };
        }
      } catch (e: any) {
        return { success: false, errors: [{ message: e.message }] };
      }
    }
  }

  private static jsonToAst(node: any, name?: string): AstNode {
    if (Array.isArray(node)) {
      return {
        type: 'Array',
        name,
        children: node.map((item, i) => this.jsonToAst(item, String(i))),
      };
    } else if (node !== null && typeof node === 'object') {
      return {
        type: 'Object',
        name,
        children: Object.entries(node).map(([k, v]) =>
          this.jsonToAst(v, k)
        ),
      };
    } else {
      return {
        type: typeof node,
        name,
        value: String(node),
      };
    }
  }

  private static cstNodeToAst(node: any): AstNode {
    const children = node.children
      ? node.children.map((c: any) => this.cstNodeToAst(c))
      : [];
    return {
      type: node.ctorName,
      value: node.sourceString,
      children: children.length > 0 ? children : undefined,
    };
  }
}
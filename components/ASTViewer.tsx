import React from 'react';
import { AstNode, ParseResult } from '../services/GrammarParser';

interface ASTViewerProps {
  grammarAst: AstNode[];
  grammarErrors?: { message: string }[];
  parseResult?: ParseResult;
}

const renderNode = (node: AstNode): React.ReactNode => (
  <li key={Math.random()}>
    <span className="font-mono">
      {node.name ? `${node.name}: ` : ''}
      {node.type}
      {node.value !== undefined ? ` (${node.value})` : ''}
    </span>
    {node.children && node.children.length > 0 && (
      <ul className="ml-4 list-disc">
        {node.children.map(child => renderNode(child))}
      </ul>
    )}
  </li>
);

export const ASTViewer: React.FC<ASTViewerProps> = ({
  grammarAst,
  grammarErrors,
  parseResult,
}) => {
  return (
    <div className="h-full overflow-auto p-2">
      {grammarErrors && grammarErrors.length > 0 && (
        <div className="bg-red-900 text-red-200 p-2 mb-2 text-sm">
          {grammarErrors.map((err, i) => (
            <div key={i}>{err.message}</div>
          ))}
        </div>
      )}
      <div>
        <h3 className="font-semibold mb-1">Grammar AST</h3>
        <ul className="ml-2 list-disc">
          {grammarAst.map(node => renderNode(node))}
        </ul>
      </div>
      {parseResult && (
        <div className="mt-4">
          <h3 className="font-semibold mb-1">
            {parseResult.success ? 'Parse Tree' : 'Parse Errors'}
          </h3>
          {parseResult.success && parseResult.ast ? (
            <ul className="ml-2 list-disc">{renderNode(parseResult.ast)}</ul>
          ) : (
            <div className="bg-red-900 text-red-200 p-2 text-sm">
              {parseResult.errors?.map((err, i) => (
                <div key={i}>{err.message}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
import React, { useState, useEffect } from 'react';
import Split from 'react-split';
import { GrammarEditor } from './GrammarEditor';
import { ASTViewer } from './ASTViewer';
import { TestInput } from './TestInput';
import { GrammarParser, AstNode, ParseResult, GrammarAstResult } from '../services/GrammarParser';
import { useAppStore } from '../store/useAppStore';
import { getDatasetProfile } from '../data/datasetProfiles';
import { convertSchemaToJSONSchema } from '../utils';

const template = `{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Example",
  "type": "object",
  "properties": {
    "name": { "type": "string" }
  },
  "required": ["name"]
}`;

export const GrammarTab: React.FC = () => {
  const { config, updateConfig } = useAppStore();
  const [grammarText, setGrammarText] = useState(config.activeGrammar || template);
  const [grammarAst, setGrammarAst] = useState<AstNode[]>([]);
  const [grammarErrors, setGrammarErrors] = useState<GrammarAstResult['errors']>();
  const [testInput, setTestInput] = useState('');
  const [parseResult, setParseResult] = useState<ParseResult>();

  useEffect(() => {
    const result = GrammarParser.generateGrammarAst('JSON Schema', grammarText);
    setGrammarAst(result.ast);
    setGrammarErrors(result.errors);
    setParseResult(undefined);
  }, [grammarText]);

  const handleParse = () => {
    const result = GrammarParser.parseTestInput('JSON Schema', grammarText, testInput);
    setParseResult(result);
  };

  const handleSetGrammar = () => {
    updateConfig({ activeGrammar: grammarText, useGrammar: true });
  };

  const handleUnsetGrammar = () => {
    updateConfig({ useGrammar: false });
  };

  const handleImportFromProfile = () => {
    const profile = getDatasetProfile(config.datasetProfileId);
    if (profile && profile.recordSchema) {
      const jsonSchema = convertSchemaToJSONSchema(profile.recordSchema);
      setGrammarText(JSON.stringify(jsonSchema, null, 2));
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="p-2 bg-gray-800 flex items-center justify-between">
        <div>
          <button onClick={handleSetGrammar} className="px-3 py-1 bg-green-600 hover:bg-green-700 text-white text-sm font-medium rounded-md mr-2">Set</button>
          <button onClick={handleUnsetGrammar} className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-md mr-2">Unset</button>
          <button onClick={handleImportFromProfile} className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md">Import from Profile</button>
        </div>
        {config.useGrammar && (
          <div className="flex items-center">
            <div className="w-3 h-3 bg-green-500 rounded-full mr-2"></div>
            <span className="text-sm text-green-400">Grammar is active</span>
          </div>
        )}
      </div>
      <Split
        className="flex flex-1"
        sizes={[50, 50]}
        minSize={200}
        gutterSize={8}
      >
        <div>
          <GrammarEditor
            text={grammarText}
            onChange={setGrammarText}
            errors={grammarErrors}
          />
        </div>
        <Split
          className="flex flex-col h-full"
          sizes={[60, 40]}
          minSize={100}
          direction="vertical"
          gutterSize={8}
        >
          <ASTViewer grammarAst={grammarAst} grammarErrors={grammarErrors} parseResult={parseResult} />
          <TestInput testInput={testInput} onChange={setTestInput} onParse={handleParse} />
        </Split>
      </Split>
    </div>
  );
};
import React from 'react';

interface TestInputProps {
  testInput: string;
  onChange: (value: string) => void;
  onParse: () => void;
}

export const TestInput: React.FC<TestInputProps> = ({
  testInput,
  onChange,
  onParse,
}) => {
  return (
    <div className="h-full flex flex-col p-2">
      <textarea
        className="flex-1 w-full border border-gray-600 rounded-lg p-2 font-mono text-sm bg-gray-800 text-white resize-none"
        value={testInput}
        onChange={e => onChange(e.target.value)}
        placeholder="Enter sample input..."
      />
      <button
        className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
        onClick={onParse}
      >
        Parse Input
      </button>
    </div>
  );
};
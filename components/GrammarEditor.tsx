import React from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { basicSetup } from '@uiw/codemirror-extensions-basic-setup';
import { json } from '@codemirror/lang-json';
import { EditorView } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';

interface GrammarEditorProps {
  text: string;
  onChange: (text: string) => void;
  errors?: { message: string }[];
}


export const GrammarEditor: React.FC<GrammarEditorProps> = ({
  text,
  onChange,
  errors,
}) => {
  const extensions = [
    basicSetup(),
    json(),
    EditorView.lineWrapping,
    oneDark,
  ];

  return (
    <div className="h-full flex flex-col">
      {/* Main editor area must use min-h-0 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <CodeMirror
          value={text}
          extensions={extensions}
          onChange={onChange}
          theme="dark"
          height="100%"
          style={{ height: "100%" }}  // Important
        />
      </div>

      {errors && errors.length > 0 && (
        <div className="bg-red-900 text-red-200 p-2 text-sm overflow-auto flex-shrink-0">
          {errors.map((err, i) => (
            <div key={i}>{err.message}</div>
          ))}
        </div>
      )}
    </div>
  );
};


// export const GrammarEditor: React.FC<GrammarEditorProps> = ({
//   text,
//   onChange,
//   errors,
// }) => {
//   const extensions = [
//     basicSetup(),
//     json(),
//     EditorView.lineWrapping,
//     oneDark,
//   ];

//   return (
//     <div className="h-full flex flex-col">
//       <div className="flex-1 overflow-hidden">
//         <CodeMirror
//           value={text}
//           height="100%"
//           extensions={extensions}
//           onChange={onChange}
//           theme="dark"
//         />
//       </div>
//       {errors && errors.length > 0 && (
//         <div className="bg-red-900 text-red-200 p-2 text-sm overflow-auto flex-shrink-0">
//           {errors.map((err, i) => (
//             <div key={i}>{err.message}</div>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// };
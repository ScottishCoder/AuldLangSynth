import React, { useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CloseIcon } from './Icons';
import { AppFile } from '../types';

interface PDFViewerModalProps {
  file: AppFile | null;
  onClose: () => void;
}

const backdropVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1 },
};

const modalVariants = {
  hidden: { scale: 0.8, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { type: 'spring' as const } },
  exit: { scale: 0.8, opacity: 0 }
};

export const PDFViewerModal: React.FC<PDFViewerModalProps> = ({ file, onClose }) => {

  const fileUrl = useMemo(() => {
    if (file?.file) {
      try {
        const url = URL.createObjectURL(file.file);
        return url;
      } catch (error) {
        console.error("Error creating object URL:", error);
        return null;
      }
    }
    return null;
  }, [file]);

  // Clean up the object URL when the component unmounts or the file changes
  useEffect(() => {
    return () => {
      if (fileUrl) {
        URL.revokeObjectURL(fileUrl);
      }
    };
  }, [fileUrl]);

  return (
    <AnimatePresence>
      {file && fileUrl && (
        <motion.div
          className="fixed inset-0 bg-black bg-opacity-75 z-50 flex justify-center items-center p-4"
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="hidden"
          onClick={onClose}
        >
          <motion.div
            className="bg-gray-800 rounded-lg shadow-xl w-full max-w-4xl h-full flex flex-col"
            variants={modalVariants}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex justify-between items-center p-4 border-b border-gray-700 flex-shrink-0">
                <h2 className="text-xl font-bold text-gray-200 truncate pr-4">{file.name}</h2>
                <button onClick={onClose} className="text-gray-400 hover:text-white">
                    <CloseIcon className="w-6 h-6" />
                </button>
            </header>
            <div className="flex-1 p-2 h-0 bg-gray-900">
                <embed
                    src={`${fileUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                    type="application/pdf"
                    width="100%"
                    height="100%"
                />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
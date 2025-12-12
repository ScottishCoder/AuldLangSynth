import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore } from '../store/useAppStore';
import { CheckCircleIcon, XCircleIcon, CloseIcon } from './Icons';

const backdropVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
};

const modalVariants = {
    hidden: { scale: 0.8, opacity: 0, y: 50 },
    visible: { scale: 1, opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 300, damping: 30 } },
    exit: { scale: 0.8, opacity: 0, y: 50 }
};

export const TestResultModal: React.FC = () => {
    const { testResult, setTestResult } = useAppStore();

    const handleClose = () => {
        setTestResult(null);
    };

    useEffect(() => {
        if (!testResult?.success) return;
        const timeout = setTimeout(() => {
            setTestResult(null);
        }, 3500);
        return () => clearTimeout(timeout);
    }, [testResult, setTestResult]);

    return (
        <>
            <AnimatePresence>
                {testResult && testResult.success && (
                    <motion.div
                        key="success-toast"
                        className="fixed bottom-6 left-6 z-50"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 20 }}
                    >
                        <div className="flex items-start space-x-3 bg-green-600 text-white rounded-lg shadow-lg px-4 py-3 min-w-[260px] max-w-sm">
                            <CheckCircleIcon className="w-6 h-6 flex-shrink-0 text-white mt-0.5" />
                            <div>
                                <p className="text-sm font-semibold">{testResult.title}</p>
                                <p className="text-xs text-green-100 mt-1">{testResult.message}</p>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <AnimatePresence>
                {testResult && !testResult.success && (
                    <motion.div
                        className="fixed inset-0 bg-black bg-opacity-75 z-50 flex justify-center items-center p-4"
                        variants={backdropVariants}
                        initial="hidden"
                        animate="visible"
                        exit="hidden"
                        onClick={handleClose}
                    >
                        <motion.div
                            className="bg-gray-800 rounded-lg shadow-xl w-full max-w-md flex flex-col border border-gray-700"
                            variants={modalVariants}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="p-6 text-center">
                                <XCircleIcon className="w-16 h-16 text-red-500 mx-auto mb-4" />
                                <h2 className="text-2xl font-bold text-red-400">
                                    {testResult.title}
                                </h2>
                                <p className="mt-2 font-semibold text-lg text-white">
                                    Failure
                                </p>
                                <p className="mt-4 text-sm text-gray-400 bg-gray-900 p-3 rounded-md font-mono whitespace-pre-wrap">
                                    {testResult.message}
                                </p>
                            </div>
                            <div className="bg-gray-700/50 px-6 py-3 flex justify-end">
                                <button
                                    onClick={handleClose}
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors"
                                >
                                    Close
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
};

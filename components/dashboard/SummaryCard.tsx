import React from 'react';
import { motion } from 'framer-motion';

interface SummaryCardProps {
  title: string;
  value: string | number;
  icon: React.ElementType;
  color: string;
}

export const SummaryCard: React.FC<SummaryCardProps> = ({ title, value, icon: Icon, color }) => {
  return (
    <motion.div 
        className="bg-gray-800 p-6 rounded-lg flex items-center space-x-4"
        whileHover={{ scale: 1.05, backgroundColor: 'rgb(31 41 55)' }} // gray-800 -> gray-700
        transition={{ type: 'spring', stiffness: 300 }}
    >
      <div className={`p-3 rounded-full bg-gray-700 ${color}`}>
        <Icon className="w-8 h-8" />
      </div>
      <div>
        <p className="text-sm text-gray-400">{title}</p>
        <p className="text-3xl font-bold text-white">{value}</p>
      </div>
    </motion.div>
  );
};
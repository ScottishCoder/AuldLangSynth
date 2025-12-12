import React from 'react';

interface DashboardChartContainerProps {
  title: string;
  children: React.ReactNode;
}

export const DashboardChartContainer: React.FC<DashboardChartContainerProps> = ({ title, children }) => {
  return (
    <div className="bg-gray-800 p-6 rounded-lg w-full h-[400px] flex flex-col min-h-0">
      <h3 className="text-lg font-semibold mb-4 text-white">{title}</h3>
      <div className="flex-1 w-full h-full min-h-0">
        {children}
      </div>
    </div>
  );
};

// export const DashboardChartContainer: React.FC<DashboardChartContainerProps> = ({ title, children }) => {
//   return (
//     <div className="bg-gray-800 p-6 rounded-lg w-full h-[400px] flex flex-col">
//       <h3 className="text-lg font-semibold mb-4 text-white">{title}</h3>
//       <div className="flex-1 w-full h-full">
//           {children}
//       </div>
//     </div>
//   );
// };
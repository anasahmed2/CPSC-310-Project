# InsightUBC Frontend

A React + TypeScript + Vite frontend for visualizing UBC course offering and facilities data.

## Getting Started

```bash
yarn install
yarn demo    # Starts both backend and frontend
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

## Data Insights

### Insight 1: Average Grade by Department (Bar Chart)

**Title:** Department Academic Performance Comparison

**Description:** A color-coded bar chart showing the average grade across all sections for each department. Bars are colored by grade range (green ≥80, blue ≥70, yellow ≥60, red <60). Users can filter the top N departments and sort by grade or name.

**Use Case / Motivation:** This visualization helps department heads benchmark their courses' academic performance against other departments and identify departments with unusually high or low averages that may need attention or support.

> **Why would a decision-maker at UBC care?** Department heads and academic advisors can quickly identify departments with unusually high failure rates or grade deflation, enabling targeted interventions such as additional tutoring resources, curriculum reviews, or grading policy adjustments.

---

### Insight 2: Building Seating Capacity Distribution (Doughnut Chart)

**Title:** Room Capacity Distribution by Building

**Description:** A doughnut chart showing the total seating capacity for each building, using the v2 API's GROUP/APPLY aggregation to sum seats by building. Includes hover tooltips with seat counts and percentages, clickable legend to toggle buildings, and a top-N filter to group smaller buildings as "Others."

**Use Case / Motivation:** Facilities planners can use this to identify buildings with underutilized rooms that could be repurposed, or overburdened buildings that need expansion.

> **Why would a decision-maker at UBC care?** Space is one of the most expensive resources at a university. This visualization enables facilities managers to quickly assess capacity distribution, identify imbalances, and make data-driven decisions about room assignments and building renovations.

---

### Insight 3: Enrollment Trends Over Time (Line Chart)

**Title:** Multi-Department Enrollment Trend Analysis

**Description:** A multi-line chart showing total enrollment (pass + fail + audit) by year for selected departments. Users can toggle up to 8 departments for comparison using interactive pill buttons. Hover shows per-year enrollment details across all visible departments.

**Use Case / Motivation:** This trend analysis helps predict future enrollment demands for course planning and resource allocation across departments.

> **Why would a decision-maker at UBC care?** Department heads and enrollment planners need to anticipate demand shifts. By seeing multi-year trends, they can proactively adjust course sections, hire instructors, and allocate classroom space before enrollment pressures materialize.

## Tech Stack

- **React 19** with TypeScript
- **Chart.js** + **react-chartjs-2** for visualizations
- **Tailwind CSS** for styling
- **Vite** for bundling and dev server
- **Sonner** for toast notifications

# Task 2: Course Explorer Frontend (15%)

Build a web-based user interface that allows users to explore course and section data without writing raw query DSL.

---

## Required Features

A user must be able to do the following using your frontend:

### Dataset Management

- Upload a zip file  
- Indicate when processing is complete  
- If successful: display the number of courses and sections that were added and modified  
- If failed: display an error message  

---

### View and Filter Course Data

- Display data in a table on initial load (first page of results), showing the following fields:
  - dept  
  - code  
  - title  
  - year  
  - instructor  
  - avg  

- Provide controls to filter the data displayed (must use the search endpoint to get the updated data):
  - Select one or more departments/subjects from a list  
  - Filter by year range (e.g., 2015-2020)  
  - Filter by instructor name (partial matching)  

- Support sorting by clicking column headers on the filtered results:
  - Single field sorting  
  - Server-side sorting  

---

## Frontend Development Setup

### Framework

Use a frontend framework (React, Vue, Svelte, etc.) **or** plain JavaScript/HTML/CSS.

---

### Project Structure

- All frontend code must be contained within your `frontend/` directory  
- Do **not** import any code from your root `src/` directory or `test/` directory  
- Create a `package.json` file in your `frontend/` directory  
- You may add frontend dependencies, but **do not** add them to your backend `package.json`  

---

### Demo Script

Your frontend `package.json` must include a demo script that completes all the steps required to interact with your frontend.

A minimal `frontend/package.json` includes a demo script that starts the backend (extend this to also launch your frontend as needed):

```json
{
  "scripts": {
    "demo": "yarn --cwd .. start"
  }
}

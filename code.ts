/// <reference types="@figma/plugin-typings" />
// This plugin finds unused local components in the current Figma file

figma.showUI(__html__, { width: 400, height: 600 });

// Message types for communication between plugin and UI
type Message =
  | { type: 'SCAN_UNUSED_COMPONENTS' }
  | { type: 'STOP_SCAN' }
  | { type: 'SELECT_COMPONENT'; id: string }
  | { type: 'SHOW_LOG' };

// Progress update message with structured fields for user-friendly display
type ProgressMessage =
  | { 
      type: 'SCAN_PROGRESS'; 
      stage: string; 
      progress: number; 
      total: number;
      stepIndex?: number;
      stepTotal?: number;
      pageIndex?: number;
      pageTotal?: number;
      pageName?: string;
      elapsedMs?: number;
    }
  | { type: 'SCAN_COMPLETE' }
  | { type: 'SCAN_LOG'; log: string[] };

// Cancellation token management
let activeScanId = 0;
let cancelRequestedForScanId: number | null = null;

// Scan log storage
let scanLog: string[] = [];

// Handle messages from UI
figma.ui.onmessage = (msg: Message) => {
  try {
    if (msg.type === 'SCAN_UNUSED_COMPONENTS') {
      // Increment scan ID and clear cancellation
      activeScanId++;
      cancelRequestedForScanId = null;
      // Don't await - let it run async to avoid blocking
      scanForUnusedComponents(activeScanId).catch((error) => {
        figma.notify('Scan failed. Please try again.');
        console.error('Scan error:', error);
      });
    } else if (msg.type === 'STOP_SCAN') {
      // Request cancellation for the current scan
      cancelRequestedForScanId = activeScanId;
    } else if (msg.type === 'SELECT_COMPONENT') {
      selectComponent(msg.id);
    } else if (msg.type === 'SHOW_LOG') {
      // Send the log to UI
      figma.ui.postMessage({
        type: 'SCAN_LOG',
        log: scanLog,
      } as ProgressMessage);
    } else {
      console.warn('Unknown message type:', msg);
    }
  } catch (error) {
    console.error('Error handling message:', error);
    figma.notify('Error processing request');
  }
};

async function scanForUnusedComponents(scanId: number): Promise<void> {
  // Track scan start time for elapsed time calculation
  const scanStartMs = Date.now();
  
  // Initialize scan log
  scanLog = [];
  const log = (message: string) => {
    const timestamp = new Date().toLocaleTimeString();
    scanLog.push(`[${timestamp}] ${message}`);
  };
  
  log('Scan started');
  
  // Helper to check if cancellation was requested
  const shouldCancel = (): boolean => {
    return cancelRequestedForScanId === scanId;
  };
  
  // Helper to compute and send partial results
  const sendPartialResults = (
    componentMetadata: Map<string, { name: string; type: string; pageName: string }>,
    componentIds: Set<string>,
    componentSetIds: Set<string>,
    usedComponentIds: Set<string>,
    usedSetIds: Set<string>
  ): void => {
    // Send "Stopping..." progress message first
    const elapsedMs = Date.now() - scanStartMs;
    figma.ui.postMessage({
      type: 'SCAN_PROGRESS',
      stage: 'Stopping...',
      progress: 0,
      total: 100,
      elapsedMs,
    } as ProgressMessage);
    
    const unusedComponentsData: Array<{ id: string; name: string; type: string; pageName: string }> = [];
    const componentSetIdsSet = new Set(componentSetIds);
    
    for (const [id, meta] of componentMetadata) {
      const isSet = componentSetIdsSet.has(id);
      const isUsed = isSet ? usedSetIds.has(id) : usedComponentIds.has(id);
      
      if (!isUsed) {
        unusedComponentsData.push({ id, ...meta });
      }
    }
    
    const MAX_RESULTS = 1000;
    const finalResults = unusedComponentsData.slice(0, MAX_RESULTS);
    
    figma.ui.postMessage({
      type: 'UNUSED_COMPONENTS_RESULT',
      payload: finalResults,
      partial: true,
      reason: 'cancelled',
    });
    
    if (unusedComponentsData.length > 0) {
      figma.notify(`Scan stopped. Found ${unusedComponentsData.length} unused component${unusedComponentsData.length > 1 ? 's' : ''} so far.`);
    } else {
      figma.notify('Scan stopped. No unused components found so far.');
    }
  };
  
  try {
    // Send initial progress
    figma.ui.postMessage({
      type: 'SCAN_PROGRESS',
      stage: 'Step 1/4: Initializing scan...',
      progress: 0,
      total: 100,
      stepIndex: 1,
      stepTotal: 4,
      elapsedMs: 0,
    } as ProgressMessage);

    // Yield control immediately to let UI render
    await new Promise(resolve => setTimeout(resolve, 10));
    
    // Check for cancellation before starting
    if (shouldCancel()) {
      figma.ui.postMessage({
        type: 'SCAN_PROGRESS',
        stage: 'Stopping...',
        progress: 0,
        total: 100,
        elapsedMs: Date.now() - scanStartMs,
      } as ProgressMessage);
      return;
    }

    // CRITICAL MEMORY OPTIMIZATION: Process page-by-page to avoid loading entire file
    const pages = figma.root.children.filter(child => child.type === 'PAGE') as PageNode[];
    const totalPages = pages.length;
    log(`Found ${totalPages} page${totalPages !== 1 ? 's' : ''} in file`);

    if (totalPages === 0) {
      log('ERROR: No pages found in file');
      figma.notify('No pages found in file');
      figma.ui.postMessage({
        type: 'UNUSED_COMPONENTS_RESULT',
        payload: [],
      });
      return;
    }

    // Only store IDs and minimal metadata, not full node objects
    const componentIds = new Set<string>();
    const componentSetIds = new Set<string>();
    const variantToSetMap = new Map<string, string>();
    const componentMetadata = new Map<string, { name: string; type: string; pageName: string }>();
    const usedComponentIds = new Set<string>();
    const usedSetIds = new Set<string>();

    // PERFORMANCE OPTIMIZATION: Progress update throttling
    let lastProgressUpdate = 0;
    const PROGRESS_THROTTLE_MS = 75; // Optimized for less overhead
    
    const sendProgressUpdate = (
      stage: string, 
      progress: number, 
      force: boolean = false,
      stepIndex?: number,
      stepTotal?: number,
      pageIndex?: number,
      pageTotal?: number,
      pageName?: string
    ) => {
      const now = Date.now();
      if (force || now - lastProgressUpdate > PROGRESS_THROTTLE_MS) {
        const elapsedMs = now - scanStartMs;
        figma.ui.postMessage({
          type: 'SCAN_PROGRESS',
          stage,
          progress,
          total: 100,
          stepIndex,
          stepTotal,
          pageIndex,
          pageTotal,
          pageName,
          elapsedMs,
        } as ProgressMessage);
        lastProgressUpdate = now;
      }
    };

    // PERFORMANCE OPTIMIZATION: Components-first strategy
    // Most Figma files have components on the first page, so we optimize for that
    sendProgressUpdate('Step 1/4: Finding components on first page...', 5, true, 1, 4);
    
    // Yield to ensure UI updates
    await new Promise(resolve => setTimeout(resolve, 10));
    
    // Check for cancellation
    if (shouldCancel()) {
      figma.ui.postMessage({
        type: 'SCAN_PROGRESS',
        stage: 'Stopping...',
        progress: 0,
        total: 100,
        elapsedMs: Date.now() - scanStartMs,
      } as ProgressMessage);
      return;
    }

    // Step 1: Scan first page for components (most common case)
    const firstPage = pages[0];
    log(`Step 1: Scanning first page "${firstPage.name.trim()}" for components`);
    sendProgressUpdate(`Step 1/4: Scanning "${firstPage.name.trim()}" for components...`, 8, true, 1, 4, 0, 1, firstPage.name.trim());
    
    const firstPageComponents = firstPage.findAll(
      (node) => node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'
    ) as (ComponentNode | ComponentSetNode)[];
    
    // Check for cancellation after findAll
    if (shouldCancel()) {
      log('Scan cancelled during component discovery');
      sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
      return;
    }
    
    log(`Found ${firstPageComponents.length} component${firstPageComponents.length !== 1 ? 's' : ''} on first page`);
    sendProgressUpdate(`Step 1/4: Found ${firstPageComponents.length} components, processing...`, 10, true, 1, 4, 0, 1, firstPage.name.trim());

    // PERFORMANCE OPTIMIZATION: Single pass - combine variant mapping, metadata collection, and Set building
    // This eliminates the need for separate loops
    const firstPageComponentIds = new Set<string>(); // Build Set during processing
    let componentsProcessed = 0;
    for (const component of firstPageComponents) {
      const id = component.id;
      const name = component.name || 'Unnamed';
      const pageName = firstPage.name.trim();
      
      if (component.type === 'COMPONENT_SET') {
        // Add component set to metadata and track it
        componentSetIds.add(id);
        firstPageComponentIds.add(id); // Add to Set immediately
        componentMetadata.set(id, {
          name,
          type: 'Component Set',
          pageName,
        });
        
        // Map all variants to their parent set in the same pass
        for (const child of component.children) {
          if (child.type === 'COMPONENT') {
            variantToSetMap.set(child.id, id);
            firstPageComponentIds.add(child.id); // Add variant to Set immediately
          }
        }
      } else {
        // Skip if this is a variant (already mapped to a set)
        if (!variantToSetMap.has(id)) {
          // Standalone component - add to metadata
          componentIds.add(id);
          firstPageComponentIds.add(id); // Add to Set immediately
          componentMetadata.set(id, {
            name,
            type: 'Component',
            pageName,
          });
        }
      }
      
      componentsProcessed++;
      // Update progress every 10 components to show activity
      if (componentsProcessed % 10 === 0 && firstPageComponents.length > 20) {
        const progress = 10 + Math.floor((componentsProcessed / firstPageComponents.length) * 4);
        sendProgressUpdate(`Step 1/4: Processing components... (${componentsProcessed}/${firstPageComponents.length})`, progress, false, 1, 4, 0, 1, firstPage.name.trim());
        await new Promise(resolve => setTimeout(resolve, 10));
        
        // Check for cancellation during processing
        if (shouldCancel()) {
          sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
          return;
        }
      }
    }

    // Clear first page components array
    // @ts-ignore - intentionally clearing for memory
    firstPageComponents.length = 0;

    await new Promise(resolve => setTimeout(resolve, 10));
    
    // Check for cancellation before Step 2
    if (shouldCancel()) {
      log('Scan cancelled before instance scanning');
      sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
      return;
    }
    
    const totalComponentsFound = componentIds.size + componentSetIds.size;
    log(`Step 1 complete: Found ${componentIds.size} standalone component${componentIds.size !== 1 ? 's' : ''} and ${componentSetIds.size} component set${componentSetIds.size !== 1 ? 's' : ''}`);
    sendProgressUpdate(`Step 1/4: Found ${totalComponentsFound} components. Starting Step 2...`, 15, true, 1, 4);

    // Step 2: Scan ALL pages for instances (need to check usage everywhere)
    log(`Step 2: Scanning ${totalPages} page${totalPages !== 1 ? 's' : ''} for component instances`);
    const INSTANCE_BATCH_SIZE = 100;
    let totalInstancesProcessed = 0;
    let totalInstancesFound = 0;

    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
      const page = pages[pageIndex];
      const pageName = page.name.trim();
      
      // Check for cancellation before each page
      if (shouldCancel()) {
        log(`Scan cancelled while scanning page ${pageIndex + 1}/${totalPages} ("${pageName}")`);
        sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
        return;
      }
      
      // Send progress before scanning this page
      const pageProgress = 15 + Math.floor((pageIndex / totalPages) * 55);
      sendProgressUpdate(
        `Step 2/4: Scanning "${pageName}" for instances (page ${pageIndex + 1}/${totalPages})...`,
        pageProgress,
        true,
        2,
        4,
        pageIndex,
        totalPages,
        pageName
      );
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Only find instances on this page (much faster than finding components too)
      const pageInstances = page.findAll((node) => node.type === 'INSTANCE') as InstanceNode[];
      
      // Check for cancellation after findAll
      if (shouldCancel()) {
        sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
        return;
      }
      
      const pageInstanceCount = pageInstances.length;
      totalInstancesFound += pageInstanceCount;
      let pageInstancesProcessed = 0;
      
      if (pageInstanceCount > 0) {
        log(`Page ${pageIndex + 1}/${totalPages} ("${pageName}"): Found ${pageInstanceCount} instance${pageInstanceCount !== 1 ? 's' : ''}`);
      }
      
      // Update immediately after finding instances
      if (pageInstanceCount > 0) {
        sendProgressUpdate(
          `Step 2/4: Found ${pageInstanceCount} instances on "${pageName}", processing...`,
          pageProgress + 1,
          true,
          2,
          4,
          pageIndex,
          totalPages,
          pageName
        );
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      
      if (pageInstanceCount > 0) {
        for (let i = 0; i < pageInstances.length; i += INSTANCE_BATCH_SIZE) {
          // Check for cancellation before each batch
          if (shouldCancel()) {
            sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
            return;
          }
          
          const batch = pageInstances.slice(i, i + INSTANCE_BATCH_SIZE);
          
          for (const instance of batch) {
            if (instance.mainComponent) {
              const mainComponentId = instance.mainComponent.id;
              
              // PERFORMANCE OPTIMIZATION: Skip instances that reference components not on first page
              // Only process instances that reference first-page components
              if (!firstPageComponentIds.has(mainComponentId)) {
                continue; // Skip this instance - component not on first page
              }
              
              usedComponentIds.add(mainComponentId);
              
              // PERFORMANCE OPTIMIZATION: Only check variant mapping if component set not already marked
              // Skip lookup if this component ID is already a used set
              if (!usedSetIds.has(mainComponentId)) {
                const parentSetId = variantToSetMap.get(mainComponentId);
                if (parentSetId) {
                  usedSetIds.add(parentSetId);
                }
              }
            }
          }
          
          pageInstancesProcessed += batch.length;
          totalInstancesProcessed += batch.length;
          
          // Yield frequently for garbage collection
          await new Promise(resolve => setTimeout(resolve, 10));
          
          // Check for cancellation after batch processing
          if (shouldCancel()) {
            sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
            return;
          }
          
          // Progress: 15% (components) + 55% (instances scanning)
          const instanceProgress = totalInstancesFound > 0 
            ? totalInstancesProcessed / totalInstancesFound 
            : (pageIndex + 1) / totalPages;
          const overallProgress = 15 + Math.floor(instanceProgress * 55);
          
          sendProgressUpdate(
            `Step 2/4: Scanning instances on "${pageName}" (page ${pageIndex + 1}/${totalPages}) - ${pageInstancesProcessed}/${pageInstanceCount} instances`,
            Math.min(overallProgress, 70),
            false,
            2,
            4,
            pageIndex,
            totalPages,
            pageName
          );
        }
      } else {
        // No instances on this page - still update progress
        const overallProgress = 15 + Math.floor(((pageIndex + 1) / totalPages) * 55);
        sendProgressUpdate(
          `Step 2/4: Scanning "${pageName}" (page ${pageIndex + 1}/${totalPages}) - no instances found`,
          Math.min(overallProgress, 70),
          false,
          2,
          4,
          pageIndex,
          totalPages,
          pageName
        );
      }

      // Clear page instances array immediately
      // @ts-ignore - intentionally clearing for memory
      pageInstances.length = 0;
      
      // PERFORMANCE OPTIMIZATION: Early exit if all components are used
      // Skip remaining pages if we've already marked all components as used
      const totalComponents = componentIds.size + componentSetIds.size;
      
      // Only count used components/sets that are actually in our tracking sets
      // (usedComponentIds may contain variant IDs which aren't in componentIds)
      let actualUsedComponents = 0;
      for (const id of usedComponentIds) {
        if (componentIds.has(id)) {
          actualUsedComponents++;
        }
      }
      const actualUsedSets = usedSetIds.size;
      const totalUsed = actualUsedComponents + actualUsedSets;
      
      if (totalUsed >= totalComponents && totalComponents > 0 && pageIndex < pages.length - 1) {
        // All components are used, skip remaining pages
        const remainingPages = pages.length - pageIndex - 1;
        log(`All ${totalComponents} components are used. Skipping remaining ${remainingPages} page${remainingPages !== 1 ? 's' : ''}`);
        sendProgressUpdate(
          `Step 2/4: All ${totalComponents} components are used, skipping remaining ${remainingPages} page${remainingPages !== 1 ? 's' : ''}...`,
          70,
          true,
          2,
          4,
          pageIndex,
          totalPages,
          pageName
        );
        break; // Exit the page loop early
      }
      
      // Yield after each page for garbage collection
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Check for cancellation after each page
      if (shouldCancel()) {
        log(`Scan cancelled after scanning page ${pageIndex + 1}/${totalPages}`);
        sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
        return;
      }
    }

    log(`Step 2 complete: Scanned ${totalPages} page${totalPages !== 1 ? 's' : ''}, found ${totalInstancesFound} total instance${totalInstancesFound !== 1 ? 's' : ''}`);

    // Step 3: SKIPPED - Only matching components on first page for maximum performance
    // PERFORMANCE OPTIMIZATION: We only track components on the first page
    // Components on other pages are ignored to maximize speed
    sendProgressUpdate('Step 3/4: Skipped (only checking first-page components)', 70, true, 3, 4);
    
    // Check for cancellation before final step
    if (shouldCancel()) {
      sendPartialResults(componentMetadata, componentIds, componentSetIds, usedComponentIds, usedSetIds);
      return;
    }

    // PERFORMANCE OPTIMIZATION #4: Optimize final result building - single iteration
    log('Step 4: Identifying unused components');
    sendProgressUpdate('Step 4/4: Identifying unused components...', 75, true, 4, 4);

    const unusedComponentsData: Array<{ id: string; name: string; type: string; pageName: string }> = [];

    // Single pass through componentMetadata - variants already filtered out
    // PERFORMANCE OPTIMIZATION: Pre-compute Set membership for faster lookups
    const componentSetIdsSet = new Set(componentSetIds);
    
    for (const [id, meta] of componentMetadata) {
      const isSet = componentSetIdsSet.has(id);
      const isUsed = isSet ? usedSetIds.has(id) : usedComponentIds.has(id);
      
      // Variants are already excluded from componentMetadata, so we only see sets/components
      if (!isUsed) {
        unusedComponentsData.push({ id, ...meta });
      }
    }
    
    const actualUsedComponents = Array.from(usedComponentIds).filter(id => componentIds.has(id)).length;
    log(`Step 4 complete: ${actualUsedComponents} component${actualUsedComponents !== 1 ? 's' : ''} used, ${usedSetIds.size} component set${usedSetIds.size !== 1 ? 's' : ''} used`);

    // Clear Maps/Sets we no longer need to free memory
    componentIds.clear();
    componentSetIds.clear();
    variantToSetMap.clear();
    usedComponentIds.clear();
    usedSetIds.clear();

    // MEMORY OPTIMIZATION: Limit results if too many
    const MAX_RESULTS = 1000;
    const hasMoreResults = unusedComponentsData.length > MAX_RESULTS;
    const finalResults = unusedComponentsData.slice(0, MAX_RESULTS);

    const scanDuration = Date.now() - scanStartMs;
    log(`Scan complete: Found ${unusedComponentsData.length} unused component${unusedComponentsData.length !== 1 ? 's' : ''} in ${(scanDuration / 1000).toFixed(1)}s`);
    if (hasMoreResults) {
      log(`Note: Showing first ${MAX_RESULTS} results (${unusedComponentsData.length} total found)`);
    }

    sendProgressUpdate('Step 4/4: Finalizing results...', 90, true, 4, 4);

    // PERFORMANCE OPTIMIZATION #3: Reduced delays
    await new Promise(resolve => setTimeout(resolve, 10));

    figma.ui.postMessage({
      type: 'SCAN_COMPLETE',
    } as ProgressMessage);

    // Send results to UI
    figma.ui.postMessage({
      type: 'UNUSED_COMPONENTS_RESULT',
      payload: finalResults,
      hasMore: hasMoreResults,
      totalFound: unusedComponentsData.length,
      partial: false,
      reason: 'completed',
    });

    // Show notification
    if (unusedComponentsData.length === 0) {
      figma.notify('No unused components found! 🎉');
    } else if (hasMoreResults) {
      figma.notify(`Found ${unusedComponentsData.length.toLocaleString()} unused components (showing first ${MAX_RESULTS})`);
    } else {
      figma.notify(`Found ${unusedComponentsData.length} unused component${unusedComponentsData.length > 1 ? 's' : ''}`);
    }
  } catch (error) {
    log(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    figma.notify('Error scanning for unused components. Try scanning again.');
    console.error('scanForUnusedComponents: Error:', error);
    
    // Send error state to UI
    const errorElapsedMs = Date.now() - scanStartMs;
    figma.ui.postMessage({
      type: 'SCAN_PROGRESS',
      stage: 'Error occurred. Please try again.',
      progress: 0,
      total: 100,
      elapsedMs: errorElapsedMs,
    } as ProgressMessage);
  }
}

function selectComponent(componentId: string): void {
  try {
    const component = figma.getNodeById(componentId);
    if (component && (component.type === 'COMPONENT' || component.type === 'COMPONENT_SET')) {
      // Select the component
      figma.currentPage.selection = [component];
      // Focus viewport on the component
      figma.viewport.scrollAndZoomIntoView([component]);
      figma.notify(`Selected: ${component.name || 'Unnamed component'}`);
    } else {
      figma.notify('Component not found');
    }
  } catch (error) {
    figma.notify('Error selecting component');
    console.error(error);
  }
}

// Don't auto-scan on load - let user trigger scan via UI button
// This prevents crashes on large files

